import { baseName, isSupportedSource, testBaseName } from "../parsers/language.js";
import type { FileRecord, RankedFile } from "../types.js";
import { pathTokens, type TaskTerms } from "./tokenize.js";

export interface RankOptions {
  recentFiles?: string[];
  frameworks?: string[];
}

function addReason(reasons: string[], reason: string): void {
  if (reasons.length < 6 && !reasons.includes(reason)) reasons.push(reason);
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

export function scoreFile(file: FileRecord, terms: TaskTerms, options: RankOptions = {}): RankedFile {
  const tokens = [...terms.tokens];
  const pathParts = pathTokens(file.relPath);
  const fileName = baseName(file.relPath).toLowerCase();
  const reasons: string[] = [];
  let score = 0;

  if (file.isTest && terms.intent !== "test") score -= 1.5;
  if (file.role === "documentation") score -= 0.25;
  if (isSupportedSource(file.language)) score += 0.2;

  for (const token of tokens) {
    let matched = false;
    if (pathParts.has(token)) {
      score += 6;
      addReason(reasons, `path matches "${token}"`);
      matched = true;
    } else if (file.relPath.toLowerCase().includes(token) && token.length >= 4) {
      score += 4;
      addReason(reasons, `path contains "${token}"`);
      matched = true;
    }
    if (fileName.includes(token) && token.length >= 3) {
      score += 3;
      addReason(reasons, `file name matches "${token}"`);
      matched = true;
    }
    const exportScore = matchScore(file.exports, token);
    if (exportScore > 0) {
      score += exportScore;
      addReason(reasons, `exports a matching symbol`);
      matched = true;
    }
    const symbolScore = matchScore(file.symbols, token);
    if (symbolScore > 0) {
      score += Math.max(2, symbolScore - 1);
      addReason(reasons, `defines a matching symbol`);
      matched = true;
    }
    if (file.imports.some((specifier) => specifier.toLowerCase().includes(token))) {
      score += 2;
      addReason(reasons, `imports a matching module`);
      matched = true;
    }
    if (file.excerpt.toLowerCase().includes(token)) {
      score += 2;
      addReason(reasons, `mentions "${token}" in the file text`);
      matched = true;
    }
    if (matched) score += 0.1;
  }

  if (terms.intent === "test" && file.isTest) {
    score += 8;
    addReason(reasons, "test file requested by the task");
  }
  if (terms.intent === "refactor" && (file.role === "service" || file.role === "component")) {
    score += 1.5;
    addReason(reasons, `role "${file.role}" is relevant to a refactor`);
  }
  if (terms.intent === "add" && (file.role === "service" || file.role === "route" || file.role === "model")) {
    score += 1;
    addReason(reasons, `role "${file.role}" is relevant to adding a feature`);
  }
  if (options.recentFiles?.includes(file.relPath)) {
    score += 2;
    addReason(reasons, "recently changed in Git");
  }
  if (file.role === "config" && /(?:config|dependency|setup|build|deploy)/i.test(terms.phrase)) {
    score += 2;
    addReason(reasons, "configuration is relevant to the task");
  }
  if (file.role === "documentation" && /(?:document|docs|readme|guide)/i.test(terms.phrase)) {
    score += 2;
    addReason(reasons, "documentation is relevant to the task");
  }

  return { file, score, reasons };
}

export function rankFiles(files: FileRecord[], terms: TaskTerms, options: RankOptions = {}): RankedFile[] {
  return files
    .map((file) => scoreFile(file, terms, options))
    .sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));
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
      .map((file) => baseName(file.relPath).replace(/\.[^.]+$/, "")),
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
