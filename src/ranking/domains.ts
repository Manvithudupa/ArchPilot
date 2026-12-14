import { isSupportedSource, testBaseName } from "../parsers/language.js";
import type {
  Confidence,
  DomainCluster,
  DomainEvidence,
  FileRecord,
  ProjectSummary,
  TaskInterpretation,
} from "../types.js";
import { DOMAIN_DEFINITIONS, type DomainDefinition } from "../task/domains.js";
import { buildImportGraph } from "./imports.js";
import { normalizeWord, pathTokens, splitWords } from "./tokenize.js";

interface FileDomainMatch {
  definition: DomainDefinition;
  score: number;
  reasons: string[];
}

function wordsForFile(file: FileRecord): string[] {
  return [
    ...pathTokens(file.relPath),
    ...file.exports.flatMap((symbol) => splitWords(symbol).map(normalizeWord)),
    ...file.symbols.flatMap((symbol) => splitWords(symbol).map(normalizeWord)),
    ...splitWords(testBaseName(file.relPath)).map(normalizeWord),
  ];
}

function domainMatchesForFile(file: FileRecord): FileDomainMatch[] {
  const pathWords = pathTokens(file.relPath);
  const words = new Set([...pathWords, ...wordsForFile(file)]);
  const matches: FileDomainMatch[] = [];
  for (const definition of DOMAIN_DEFINITIONS) {
    let score = 0;
    const reasons: string[] = [];
    for (const term of definition.terms) {
      const normalizedTerm = normalizeWord(term);
      if (!words.has(normalizedTerm)) continue;
      if (pathWords.has(normalizedTerm)) {
        score += 6;
        reasons.push(`path segment matches "${normalizedTerm}"`);
      } else if (
        file.exports.some((symbol) => normalizeWord(symbol).includes(normalizedTerm)) ||
        file.symbols.some((symbol) => normalizeWord(symbol).includes(normalizedTerm))
      ) {
        score += 4;
        reasons.push(`symbol mentions "${normalizedTerm}"`);
      } else {
        score += 2;
        reasons.push(`test or name mentions "${normalizedTerm}"`);
      }
    }
    if (score > 0) matches.push({ definition, score, reasons: [...new Set(reasons)] });
  }
  return matches;
}

function clusterConfidence(cluster: DomainCluster): Confidence {
  const hasLayer = cluster.files.some((path) =>
    /(?:^|\/)(?:routes?|services?|models?|api|handlers?)\//.test(path),
  );
  const hasTest = cluster.files.some((path) => /(?:^|\/)(?:tests?|__tests__|specs?)\//.test(path));
  if (cluster.files.length >= 3 && hasLayer) return "high";
  if (cluster.files.length >= 2 || (hasLayer && hasTest)) return "medium";
  return "low";
}

/**
 * Build domain clusters from path words, symbols, tests, and local imports.
 * A cluster with no concrete file evidence is omitted.
 */
export function detectDomainClusters(files: FileRecord[]): DomainCluster[] {
  const importGraph = buildImportGraph(files);
  const groups = new Map<
    string,
    { definition: DomainDefinition; files: Map<string, { score: number; reasons: string[] }> }
  >();

  for (const file of files) {
    if (!isSupportedSource(file.language) && !file.isTest) {
      const lower = file.relPath.toLowerCase();
      if (!/(?:^|\/)(?:migrations?|db\/migrate)\//.test(lower)) continue;
    }
    for (const match of domainMatchesForFile(file)) {
      const group = groups.get(match.definition.id) ?? {
        definition: match.definition,
        files: new Map(),
      };
      const current = group.files.get(file.relPath) ?? { score: 0, reasons: [] };
      current.score += match.score;
      current.reasons.push(...match.reasons);
      group.files.set(file.relPath, current);
      groups.set(match.definition.id, group);
    }
  }

  const clusters: DomainCluster[] = [];
  for (const group of groups.values()) {
    const entries = [...group.files.entries()]
      .map(([path, value]) => ({ path, ...value, reasons: [...new Set(value.reasons)] }))
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

    // Add a supporting model or service only when a direct domain file imports
    // it or is imported by it. This keeps the cluster about concrete code.
    const directPaths = new Set(entries.map((entry) => entry.path));
    for (const file of files) {
      if (directPaths.has(file.relPath)) continue;
      if (!["route", "service", "model"].includes(file.role)) continue;
      const links = importGraph.get(file.relPath);
      const importsDomainFile = links?.imports.some((target) => directPaths.has(target)) === true;
      const importedByDomainFile =
        links?.importedBy.some((source) => directPaths.has(source)) === true;
      if (!importsDomainFile && !importedByDomainFile) continue;
      entries.push({
        path: file.relPath,
        score: 2,
        reasons: [
          importsDomainFile
            ? `imports a ${group.definition.label.toLowerCase()} file`
            : `is imported by a ${group.definition.label.toLowerCase()} file`,
        ],
      });
    }

    const evidence: DomainEvidence[] = entries.slice(0, 8).map((entry) => ({
      path: entry.path,
      reason: entry.reasons[0] ?? "matches the domain name",
    }));
    const cluster: DomainCluster = {
      id: group.definition.id,
      label: group.definition.label,
      confidence: "low",
      score: entries.reduce((sum, entry) => sum + entry.score, 0),
      files: entries.slice(0, 20).map((entry) => entry.path),
      evidence,
    };
    cluster.confidence = clusterConfidence(cluster);
    if (cluster.score >= 3 && cluster.files.length > 0) clusters.push(cluster);
  }

  return clusters.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/**
 * Choose a cluster only when the task names its domain and the repository has
 * evidence for it. The task text alone does not create a cluster.
 */
export function selectLikelyDomain(
  interpretation: TaskInterpretation,
  clusters: DomainCluster[],
): DomainCluster | null {
  const candidates = clusters.filter((cluster) => interpretation.domains.includes(cluster.id));
  if (candidates.length === 0) return null;
  const ranked = candidates.sort((a, b) => {
    const aOrder = interpretation.domains.indexOf(a.id);
    const bOrder = interpretation.domains.indexOf(b.id);
    return aOrder - bOrder || b.score - a.score;
  });
  const selected = ranked[0];
  if (!selected) return null;
  const taskWords = new Set(
    [...interpretation.concepts, ...interpretation.technicalTerms].map(normalizeWord),
  );
  const evidence = [...selected.evidence].sort((a, b) => {
    const aMatch = [...taskWords].some((word) => a.path.toLowerCase().includes(word)) ? 1 : 0;
    const bMatch = [...taskWords].some((word) => b.path.toLowerCase().includes(word)) ? 1 : 0;
    return bMatch - aMatch || a.path.localeCompare(b.path);
  });
  const result = { ...selected, evidence };
  if (interpretation.domains.length > 1 && result.confidence === "high") {
    return { ...result, confidence: "medium" };
  }
  return result;
}

export function domainForFile(
  relPath: string,
  clusters: DomainCluster[],
  summary?: ProjectSummary,
): string | null {
  const direct = clusters.find((cluster) => cluster.files.includes(relPath));
  if (direct) return direct.id;
  if (!summary) return null;
  const risk = summary.riskAreas.find((area) => area.paths.includes(relPath));
  return risk ? risk.label : null;
}
