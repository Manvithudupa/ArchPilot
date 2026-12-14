import { baseName, isSupportedSource, testBaseName } from "../parsers/language.js";
import type { Confidence, FileRecord, RankedFile, Relation } from "../types.js";
import { pathTokens, type TaskTerms } from "./tokenize.js";

export interface RankOptions {
  recentFiles?: string[];
  frameworks?: string[];
  /** Files at or above this score can support indirect import matches. */
  minRelevanceScore?: number;
}

/**
 * Words that describe a layer, not a feature. They get a small path-only
 * weight so that "refactor the payment service" does not match every service.
 */
const GENERIC_TOKENS = new Set([
  "api",
  "apis",
  "class",
  "classes",
  "code",
  "codebase",
  "component",
  "components",
  "directory",
  "directories",
  "file",
  "files",
  "folder",
  "folders",
  "function",
  "functions",
  "layer",
  "layers",
  "logic",
  "model",
  "models",
  "module",
  "modules",
  "project",
  "repo",
  "repository",
  "route",
  "routes",
  "service",
  "services",
  "source",
  "test",
  "tests",
]);

const MODULE_EXTENSION = /\.[^.]+$/;

function stripModuleExtension(value: string): string {
  const slash = value.lastIndexOf("/");
  const dot = value.lastIndexOf(".");
  return dot > slash && dot > 0 ? value.slice(0, dot) : value;
}

function addReason(reasons: string[], reason: string, limit = 6): void {
  if (reasons.length < limit && !reasons.includes(reason)) reasons.push(reason);
}

function addEvidence(evidence: string[], entry: string, limit = 10): void {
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

function confidenceFor(score: number, relation: Relation): Confidence {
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
  let score = 0;
  let specificMatch = false;

  for (const token of tokens) {
    const generic = GENERIC_TOKENS.has(token);
    let matched = false;

    if (pathParts.has(token)) {
      score += generic ? 0.5 : 6;
      addReason(reasons, `path segment matches "${token}"`);
      addEvidence(evidence, `path:${file.relPath}`);
      matched = true;
      if (!generic) specificMatch = true;
    } else if (file.relPath.toLowerCase().includes(token) && token.length >= 4) {
      score += generic ? 0 : 4;
      addReason(reasons, `path contains "${token}"`);
      addEvidence(evidence, `path:${file.relPath}`);
      matched = true;
      if (!generic) specificMatch = true;
    }

    if (!generic && fileName.includes(token) && token.length >= 3) {
      score += 3;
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

    if (!generic && file.imports.some((specifier) => specifier.toLowerCase().includes(token))) {
      score += 2;
      addReason(reasons, `imports a module that matches "${token}"`);
      const matchingImport = file.imports.find((specifier) =>
        specifier.toLowerCase().includes(token),
      );
      if (matchingImport) addEvidence(evidence, `import:${matchingImport}`);
      matched = true;
      specificMatch = true;
    }

    if (file.excerpt.toLowerCase().includes(token) && token.length >= 4) {
      score += 2;
      addReason(reasons, `file text mentions "${token}"`);
      addEvidence(evidence, `text:${token}`);
      matched = true;
      if (!generic) specificMatch = true;
    }

    if (matched && !generic) score += 0.1;
  }

  if (terms.intent === "test" && file.isTest) {
    score += 20;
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
  if (specificMatch && options.recentFiles?.includes(file.relPath)) {
    score += 0.5;
    addReason(reasons, "recently changed in Git");
    addEvidence(evidence, "git:recent");
  }
  if (file.role === "config" && /(?:config|dependency|setup|build|deploy)/i.test(terms.phrase)) {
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
  if (isSupportedSource(file.language) && specificMatch) {
    addEvidence(evidence, `language:${file.language}`);
  }

  const relation: Relation = "direct";
  return {
    file,
    score,
    reasons,
    evidence,
    confidence: confidenceFor(score, relation),
    relation,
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
  const ranked = files
    .map((file) => scoreFile(file, terms, options))
    .sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));

  const direct = ranked.filter(
    (entry) => !entry.file.isTest && entry.score >= minScore && entry.reasons.length > 0,
  );
  if (direct.length === 0) return ranked;

  for (const entry of ranked) {
    if (entry.file.isTest || entry.score >= minScore) continue;
    const importer = direct.find((target) =>
      entry.file.imports.some((specifier) => importMatchesTarget(specifier, target.file.relPath)),
    );
    if (importer) {
      entry.score += 3;
      entry.relation = "indirect";
      addReason(entry.reasons, `imports \`${importer.file.relPath}\`, which the task matches`, 8);
      addEvidence(entry.evidence, `import:${importer.file.relPath}`);
      entry.confidence = confidenceFor(entry.score, entry.relation);
    }
  }

  for (const entry of ranked) {
    if (entry.file.isTest || entry.score > 0) continue;
    const dependency = direct.find((target) =>
      target.file.imports.some((specifier) => importMatchesTarget(specifier, entry.file.relPath)),
    );
    if (dependency) {
      entry.score += 1.5;
      entry.relation = "indirect";
      addReason(
        entry.reasons,
        `imported by \`${dependency.file.relPath}\`, which the task matches`,
        8,
      );
      addEvidence(entry.evidence, `imported-by:${dependency.file.relPath}`);
      entry.confidence = "low";
    }
  }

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
    .filter((ranked) => ranked.score > 0 && !reasons.has(ranked.file.relPath))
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
