import { baseName, sourceBaseName, testBaseName } from "../parsers/language.js";
import type {
  Confidence,
  DomainCluster,
  FileRecord,
  RankedFile,
  Relation,
  TaskInterpretation,
} from "../types.js";
import { buildImportGraph, type ImportGraph } from "./imports.js";
import { pathTokens, type TaskTerms } from "./tokenize.js";

export interface RankOptions {
  recentFiles?: string[];
  frameworks?: string[];
  /** Files at or above this score can support indirect import matches. */
  minRelevanceScore?: number;
  interpretation?: TaskInterpretation;
  domain?: DomainCluster | null;
  domainClusters?: DomainCluster[];
  importGraph?: ImportGraph;
}

/**
 * Words that describe a layer, not a feature. They get a tiny path-only
 * weight so that "refactor the payment service" does not match every service.
 */
const GENERIC_TOKENS = new Set([
  "add",
  "api",
  "apis",
  "app",
  "change",
  "classes",
  "code",
  "codebase",
  "component",
  "components",
  "create",
  "data",
  "default",
  "directory",
  "directories",
  "export",
  "exports",
  "feature",
  "file",
  "files",
  "fix",
  "folder",
  "folders",
  "function",
  "functions",
  "import",
  "imports",
  "interface",
  "helper",
  "helpers",
  "implement",
  "layer",
  "layers",
  "logic",
  "model",
  "models",
  "modify",
  "module",
  "modules",
  "new",
  "return",
  "project",
  "refactor",
  "remove",
  "repo",
  "repository",
  "route",
  "routes",
  "service",
  "services",
  "socket",
  "source",
  "src",
  "support",
  "web",
  "test",
  "tests",
  "update",
  "util",
  "utils",
  "async",
  "const",
  "class",
  "type",
]);

const MODULE_EXTENSION = /\.[^.]+$/;
const GENERATED_PATH =
  /(?:^|\/)(?:dist|build|coverage|generated|node_modules)\/|\.min\.(?:js|css)$|\.generated\.[a-z]+$/i;

function stripModuleExtension(value: string): string {
  const slash = value.lastIndexOf("/");
  const dot = value.lastIndexOf(".");
  return dot > slash && dot > 0 ? value.slice(0, dot) : value;
}

function addReason(reasons: string[], reason: string, limit = 8): void {
  if (reasons.length < limit && !reasons.includes(reason)) reasons.push(reason);
}

function addEvidence(evidence: string[], entry: string, limit = 12): void {
  if (evidence.length < limit && !evidence.includes(entry)) evidence.push(entry);
}

function matchScore(values: string[], token: string): number {
  let score = 0;
  for (const value of values) {
    const lower = value.toLowerCase();
    if (lower === token) score = Math.max(score, 5);
    else if (lower.includes(token) && token.length >= 3) score = Math.max(score, 3);
  }
  return score;
}

function confidenceFor(score: number, relation: Relation, specific: boolean): Confidence {
  if (!specific) return "low";
  if (relation === "direct" && score >= 10) return "high";
  if (score >= 5) return "medium";
  return "low";
}

/**
 * Check whether an import specifier points at a repository file.
 * This is a lexical check, not module resolution.
 */
export function importMatchesTarget(specifier: string, targetRelPath: string): boolean {
  const clean = specifier.split("?")[0] ?? specifier;
  if (!clean.startsWith(".") && !clean.startsWith("@/") && !clean.startsWith("~/")) return false;
  const target = stripModuleExtension(targetRelPath.replace(/\\/g, "/"));
  let remainder = stripModuleExtension(clean);
  if (remainder.startsWith("@/") || remainder.startsWith("~/")) {
    remainder = remainder.slice(2);
  } else {
    remainder = remainder.replace(/^(?:\.\.?\/)+/, "");
  }
  if (!remainder) return false;
  return target === remainder || target.endsWith(`/${remainder}`);
}

function isDomainFile(file: FileRecord, domain: DomainCluster | null | undefined): boolean {
  return domain?.files.includes(file.relPath) === true;
}

function relatedTestsFor(file: FileRecord, testsByBase: Map<string, string[]>): string[] {
  const paths = new Set(file.testAssociation);
  const base = sourceBaseName(file.relPath).toLowerCase();
  for (const testPath of testsByBase.get(base) ?? []) paths.add(testPath);
  return [...paths].sort().slice(0, 5);
}

export function scoreFile(
  file: FileRecord,
  terms: TaskTerms,
  options: RankOptions = {},
): RankedFile {
  const tokens = [...terms.tokens];
  const pathParts = pathTokens(file.relPath);
  const fileName = baseName(file.relPath).toLowerCase();
  const reasons: string[] = [];
  const evidence: string[] = [];
  const matchedTerms = new Set<string>();
  let score = 0;
  let specificMatch = false;

  for (const token of tokens) {
    const generic = GENERIC_TOKENS.has(token);
    let matched = false;

    if (pathParts.has(token)) {
      score += generic ? 0.25 : 6;
      addReason(reasons, `path segment matches "${token}"`);
      addEvidence(evidence, `path:${file.relPath}`);
      matched = true;
      if (!generic) specificMatch = true;
    } else if (file.relPath.toLowerCase().includes(token) && token.length >= 4) {
      score += generic ? 0 : 3;
      addReason(reasons, `path contains "${token}"`);
      addEvidence(evidence, `path:${file.relPath}`);
      matched = true;
      if (!generic) specificMatch = true;
    }

    if (!generic && fileName.includes(token) && token.length >= 3) {
      score += 2;
      addReason(reasons, `file name matches "${token}"`);
      addEvidence(evidence, `file:${baseName(file.relPath)}`);
      matched = true;
      specificMatch = true;
    }

    const exportScore = matchScore(file.exports, token);
    if (!generic && exportScore > 0) {
      score += exportScore;
      addReason(reasons, `exports a symbol that matches "${token}"`);
      for (const symbol of file.exports.slice(0, 4)) {
        if (symbol.toLowerCase().includes(token)) addEvidence(evidence, `export:${symbol}`);
      }
      matched = true;
      specificMatch = true;
    }

    const symbolScore = matchScore(file.symbols, token);
    if (!generic && symbolScore > 0) {
      score += Math.max(2, symbolScore - 1);
      addReason(reasons, `defines a symbol that matches "${token}"`);
      for (const symbol of file.symbols.slice(0, 4)) {
        if (symbol.toLowerCase().includes(token)) addEvidence(evidence, `symbol:${symbol}`);
      }
      matched = true;
      specificMatch = true;
    }

    if (
      !generic &&
      token.length >= 4 &&
      file.imports.some((specifier) => specifier.toLowerCase().includes(token))
    ) {
      score += 1.5;
      addReason(reasons, `imports a module that matches "${token}"`);
      const matchingImport = file.imports.find((specifier) =>
        specifier.toLowerCase().includes(token),
      );
      if (matchingImport) addEvidence(evidence, `import:${matchingImport}`);
      matched = true;
      specificMatch = true;
    }

    if (!generic && file.excerpt.toLowerCase().includes(token) && token.length >= 4) {
      // Text alone is weak evidence. It can support review, but it does not
      // make a file a strong match without a path, symbol, or import match.
      score += 0.75;
      addReason(reasons, `file text mentions "${token}"`);
      addEvidence(evidence, `text:${token}`);
      matched = true;
    }

    if (matched && !generic) {
      score += 0.1;
      matchedTerms.add(token);
    }
  }

  if (terms.intent === "test" && file.isTest) {
    score += 20;
    specificMatch = true;
    addReason(reasons, "test file requested by the task");
    addEvidence(evidence, `test:${file.relPath}`);
  }
  if (
    specificMatch &&
    terms.intent === "refactor" &&
    (file.role === "service" || file.role === "component")
  ) {
    score += 1.5;
    addReason(reasons, `role "${file.role}" is relevant to a refactor`);
    addEvidence(evidence, `role:${file.role}`);
  }
  if (
    specificMatch &&
    terms.intent === "add" &&
    (file.role === "service" || file.role === "route" || file.role === "model")
  ) {
    score += 1;
    addReason(reasons, `role "${file.role}" is relevant to adding a feature`);
    addEvidence(evidence, `role:${file.role}`);
  }
  if (terms.intent === "migrate" && /(?:^|\/)migrations?\//i.test(file.relPath)) {
    score += 8;
    specificMatch = true;
    addReason(reasons, "file is a database migration");
    addEvidence(evidence, `migration:${file.relPath}`);
  }
  if (specificMatch && options.recentFiles?.includes(file.relPath)) {
    score += 0.5;
    addReason(reasons, "recently changed in Git");
    addEvidence(evidence, "git:recent");
  }
  if (
    file.role === "config" &&
    /(?:config|dependency|setup|build|deploy|provider)/i.test(terms.phrase)
  ) {
    score += 2;
    addReason(reasons, "configuration is relevant to the task");
    addEvidence(evidence, `role:${file.role}`);
  }
  if (file.role === "documentation" && /(?:document|docs|readme|guide)/i.test(terms.phrase)) {
    score += 2;
    addReason(reasons, "documentation is relevant to the task");
    addEvidence(evidence, `role:${file.role}`);
  }
  if (specificMatch && file.testAssociation.length > 0) {
    score += 0.5;
    addReason(reasons, "a related test file exists");
    addEvidence(evidence, `test-association:${file.testAssociation[0]}`);
  }
  if (GENERATED_PATH.test(file.relPath)) {
    score -= 5;
    if (score < 0) score = 0;
    addReason(reasons, "generated file: lower priority");
  }

  const inDomain = isDomainFile(file, options.domain);
  const domainPathEvidence =
    options.domain?.evidence.some(
      (entry) => entry.path === file.relPath && entry.reason.startsWith("path segment"),
    ) === true;
  if (inDomain && options.domain) {
    if (specificMatch && domainPathEvidence) {
      score += 3;
      addReason(reasons, `belongs to the likely ${options.domain.label.toLowerCase()} domain`);
      addEvidence(evidence, `domain:${options.domain.id}`);
    } else if (!specificMatch) {
      // A domain label alone is not enough to make a file a strong match.
      score += 1.5;
      addReason(
        reasons,
        `shares the ${options.domain.label.toLowerCase()} domain but lacks task-specific evidence`,
      );
      addEvidence(evidence, `domain:${options.domain.id}`);
    }
  }

  if (/(?:^|\/)migrations?\//i.test(file.relPath) && terms.intent !== "migrate") {
    score = Math.min(score, Math.max(0.1, (options.minRelevanceScore ?? 3) - 0.1));
    addReason(reasons, "migration file is review-only unless the task asks for a migration");
  }

  if (!specificMatch) {
    // Generic words, a role, or a domain label may help review, but they must
    // never create a strong match.
    score = Math.min(score, Math.max(0.1, (options.minRelevanceScore ?? 3) - 0.1));
  }

  const relation: Relation = "direct";
  const domain =
    options.domain?.files.includes(file.relPath) === true
      ? options.domain.id
      : (options.domainClusters?.find((cluster) => cluster.files.includes(file.relPath))?.id ??
        null);

  return {
    file,
    score,
    reasons,
    evidence,
    confidence: confidenceFor(score, relation, specificMatch),
    relation,
    matchedTerms: [...matchedTerms].sort(),
    specificEvidence: specificMatch,
    domain,
    relatedTests: [],
    resolvedImports: [],
    importedBy: [],
  };
}

/**
 * Rank files deterministically. Ties are broken by repository-relative path.
 * The second pass adds import relationships around files that already match.
 */
export function rankFiles(
  files: FileRecord[],
  terms: TaskTerms,
  options: RankOptions = {},
): RankedFile[] {
  const minScore = options.minRelevanceScore ?? 3;
  const importGraph = options.importGraph ?? buildImportGraph(files);
  const testsByBase = new Map<string, string[]>();
  for (const file of files) {
    if (!file.isTest) continue;
    const base = testBaseName(file.relPath).toLowerCase();
    const list = testsByBase.get(base) ?? [];
    list.push(file.relPath);
    testsByBase.set(base, list);
  }

  const ranked = files
    .map((file) => {
      const entry = scoreFile(file, terms, { ...options, importGraph });
      entry.relatedTests = relatedTestsFor(file, testsByBase);
      entry.resolvedImports = importGraph.get(file.relPath)?.imports ?? [];
      entry.importedBy = importGraph.get(file.relPath)?.importedBy ?? [];
      return entry;
    })
    .sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));

  const direct = ranked.filter(
    (entry) =>
      !entry.file.isTest &&
      entry.score >= minScore &&
      entry.reasons.length > 0 &&
      entry.specificEvidence &&
      entry.evidence.some((value) => value.startsWith("path:") || value.startsWith("file:")),
  );
  if (direct.length === 0) return ranked;

  for (const entry of ranked) {
    if (entry.file.isTest) continue;
    if (direct.some((candidate) => candidate.file.relPath === entry.file.relPath)) continue;
    const importsTarget = entry.resolvedImports.find((target) =>
      direct.some((candidate) => candidate.file.relPath === target),
    );
    if (importsTarget) {
      entry.score += 3;
      entry.relation = "indirect";
      entry.specificEvidence = true;
      addReason(entry.reasons, `imports \`${importsTarget}\`, which the task matches`);
      addEvidence(entry.evidence, `import:${importsTarget}`);
      entry.confidence = confidenceFor(entry.score, entry.relation, true);
      continue;
    }
    const importedBy = entry.importedBy.find((source) =>
      direct.some((candidate) => candidate.file.relPath === source),
    );
    if (importedBy) {
      entry.score += 1.5;
      entry.relation = "indirect";
      entry.specificEvidence = true;
      addReason(entry.reasons, `is imported by \`${importedBy}\`, which the task matches`);
      addEvidence(entry.evidence, `imported-by:${importedBy}`);
      entry.confidence = confidenceFor(entry.score, entry.relation, true);
    }
  }

  // Tests are associated with selected sources, not ranked as implementation
  // files. Keep the test entries available for findRelatedTests.
  return ranked.sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));
}

export interface RelatedTests {
  files: FileRecord[];
  reasons: Map<string, string>;
}

export function findRelatedTests(
  selected: FileRecord[],
  allFiles: FileRecord[],
  terms: TaskTerms,
  options: RankOptions = {},
): RelatedTests {
  const tests = allFiles.filter((file) => file.isTest);
  const byPath = new Map(tests.map((file) => [file.relPath, file]));
  const reasons = new Map<string, string>();
  const selectedBases = new Set(
    selected
      .filter((file) => !file.isTest)
      .map((file) => baseName(file.relPath).replace(MODULE_EXTENSION, "")),
  );

  for (const source of selected) {
    for (const testPath of source.testAssociation) {
      if (byPath.has(testPath)) {
        reasons.set(testPath, `tests \`${source.relPath}\``);
      }
    }
  }

  for (const test of tests) {
    const base = testBaseName(test.relPath);
    if (selectedBases.has(base) && !reasons.has(test.relPath)) {
      reasons.set(test.relPath, "name matches a selected source file");
    }
  }

  const taskMatched = rankFiles(tests, terms, options)
    .filter(
      (ranked) => ranked.score > 0 && ranked.specificEvidence && !reasons.has(ranked.file.relPath),
    )
    .slice(0, 4);
  for (const ranked of taskMatched) {
    reasons.set(ranked.file.relPath, ranked.reasons[0] ?? "matches the task terms");
  }

  return {
    files: [...reasons.keys()]
      .map((relPath) => byPath.get(relPath))
      .filter((file): file is FileRecord => file !== undefined)
      .sort((a, b) => a.relPath.localeCompare(b.relPath))
      .slice(0, 10),
    reasons,
  };
}
