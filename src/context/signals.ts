import { importMatchesTarget } from "../ranking/rank.js";
import { normalizeWord, type TaskTerms } from "../ranking/tokenize.js";
import type { FileRecord, ProjectSummary, RankedFile, RiskArea } from "../types.js";

export function selectRiskAreas(
  summary: ProjectSummary,
  terms: TaskTerms,
  selected: RankedFile[],
): RiskArea[] {
  const selectedPaths = new Set(selected.map((ranked) => ranked.file.relPath));
  const taskTokens = new Set([...terms.tokens].map(normalizeWord));
  return summary.riskAreas.filter((area) => {
    const labelTokens = new Set(
      area.label
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean)
        .map(normalizeWord),
    );
    const labelMatches = [...taskTokens].some((token) => labelTokens.has(token));
    const pathMatches = area.paths.some((path) => selectedPaths.has(path));
    const importMatches = area.paths.some((path) =>
      selected.some((entry) =>
        entry.file.imports.some((specifier) => importMatchesTarget(specifier, path)),
      ),
    );
    return labelMatches || pathMatches || importMatches;
  });
}

export function buildReusePatterns(
  summary: ProjectSummary,
  files: FileRecord[],
  terms: TaskTerms,
  mode: "context" | "plan" = "context",
): string[] {
  const patterns: string[] = [];
  const rules = summary.conventions.rules.filter((rule) =>
    /import|helper|validat|error|database|test|api/i.test(rule.text),
  );
  for (const rule of rules.slice(0, 3)) patterns.push(rule.text);

  const shared = files
    .filter((file) => /(?:^|\/)(?:lib|utils?|helpers?|shared)\//.test(file.relPath))
    .filter((file) => file.exports.length > 0)
    .sort((a, b) => {
      const aMatch = [...terms.tokens].some((token) => a.relPath.toLowerCase().includes(token));
      const bMatch = [...terms.tokens].some((token) => b.relPath.toLowerCase().includes(token));
      return Number(bMatch) - Number(aMatch) || a.relPath.localeCompare(b.relPath);
    })
    .slice(0, 4);
  for (const file of shared) {
    patterns.push(
      `Reuse ${file.exports
        .slice(0, 3)
        .map((symbol) => `\`${symbol}\``)
        .join(", ")} from \`${file.relPath}\` if it fits the task.`,
    );
  }
  if (mode === "context" && summary.entryPoints.length > 0) {
    patterns.push(
      `Start from the detected entry point \`${summary.entryPoints[0]}\` when you need to trace behavior.`,
    );
  }
  return patterns;
}

export function buildImplementationSequence(
  summary: ProjectSummary,
  selected: RankedFile[],
  mode: "context" | "plan" = "context",
): string[] {
  const testTool = summary.testFrameworks[0] ?? "the existing test setup";
  if (selected.length === 0) {
    return [
      "No strongly relevant files were found for this task.",
      "Inspect the repository structure and the review files listed for candidates.",
      "Describe the task with exact file names, symbols, or route names, then run the command again.",
      `After you identify the files, add or update tests with ${testTool}.`,
      "Run the verification commands and `archpilot verify`.",
    ];
  }
  const first = selected[0]?.file.relPath;
  const layer = summary.layers[0]?.name;
  if (mode === "plan") {
    return [
      `Review the estimated affected files${first ? `, starting with \`${first}\`` : ""}.`,
      "Confirm the task boundaries and identify reusable helpers before editing.",
      layer
        ? `Keep changes inside the detected ${layer} boundary where possible.`
        : "Keep changes inside existing modules and avoid new layers.",
      "Make the smallest code change that satisfies the task.",
      `Add or update tests with ${testTool}.`,
      "Run the verification commands and inspect the diff for unrelated changes.",
    ];
  }
  return [
    "Read the read-first files and repository rules listed above.",
    "Check existing helpers, symbols, and tests before you add new code.",
    `Make the smallest change that completes the task${first ? `, starting with \`${first}\`` : ""}.`,
    summary.layers.length > 0
      ? `Keep the change inside the detected layers: ${summary.layers
          .slice(0, 3)
          .map((entry) => entry.name)
          .join(", ")}.`
      : "Keep the change inside the existing modules.",
    `Add or update tests with ${testTool}.`,
    "Run the verification commands and `archpilot verify`.",
    "Review high-risk areas and explain the impact of the change.",
  ];
}
