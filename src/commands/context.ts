import { join } from "node:path";
import { CliError } from "../errors.js";
import { createLogger, printJson } from "../output/logger.js";
import { findRelatedTests, importMatchesTarget, rankFiles } from "../ranking/rank.js";
import { selectRelevantFiles } from "../ranking/select.js";
import { tokenizeTask } from "../ranking/tokenize.js";
import { buildContextMarkdown } from "../reports/context.js";
import { readAgentRules } from "../rules/agentFiles.js";
import { redactText } from "../security/redact.js";
import type {
  Confidence,
  FileRecord,
  ProjectSummary,
  RankedFile,
  Relation,
  RiskArea,
} from "../types.js";
import { slugify } from "../utils/slug.js";
import { toPosixPath, uniqueSorted } from "../utils/text.js";
import { archpilotPaths } from "../config/config.js";
import {
  openProject,
  parsePositiveInteger,
  selectProtectedFiles,
  verificationCommands,
  writeGeneratedFile,
} from "./shared.js";

export interface ContextOptions {
  cwd: string;
  task: string;
  maxFiles?: string;
  stdout?: boolean;
  includeLowConfidence?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
  quiet?: boolean;
}

export interface ContextFileResult {
  path: string;
  role: string;
  score: number;
  confidence: Confidence;
  relation: Relation;
  reasons: string[];
  evidence: string[];
}

export interface ContextResult {
  ok: true;
  task: string;
  outputPath: string | null;
  relevantFiles: ContextFileResult[];
  possibleFiles: ContextFileResult[];
  noStrongMatches: boolean;
  minRelevanceScore: number;
  relatedTests: string[];
  riskAreas: string[];
  maxFiles: number;
  provider: string;
  note?: string;
}

export function selectRiskAreas(
  summary: ProjectSummary,
  terms: ReturnType<typeof tokenizeTask>,
  selected: RankedFile[],
): RiskArea[] {
  const selectedPaths = new Set(selected.map((ranked) => ranked.file.relPath));
  return summary.riskAreas.filter((area) => {
    const labelTokens = new Set(
      area.label
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean),
    );
    const labelMatches = [...terms.tokens].some((token) => labelTokens.has(token));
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
  terms: ReturnType<typeof tokenizeTask>,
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
      "Inspect the repository structure and the possible files listed for review.",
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
    "Read the relevant files and repository rules listed above.",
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

function toFileResult(entry: RankedFile): ContextFileResult {
  return {
    path: entry.file.relPath,
    role: entry.file.role,
    score: Math.round(entry.score * 100) / 100,
    confidence: entry.confidence,
    relation: entry.relation,
    reasons: entry.reasons,
    evidence: entry.evidence,
  };
}

export function runContext(options: ContextOptions): ContextResult {
  const logger = createLogger(options);
  const task = options.task.trim();
  if (!task) {
    throw new CliError("A task description is required.", {
      exitCode: 2,
      hint: 'Example: archpilot context "Add team invitations"',
    });
  }
  const requestedMax = parsePositiveInteger(options.maxFiles, "--max-files");
  const project = openProject(options.cwd);
  try {
    const maxFiles = requestedMax ?? project.config.output.maxContextFiles;
    const minScore = project.config.ranking.minRelevanceScore;
    const terms = tokenizeTask(task);
    const ranked = rankFiles(project.files, terms, {
      recentFiles: project.summary.git.recentFiles,
      frameworks: project.summary.frameworks,
      minRelevanceScore: minScore,
    });
    const selection = selectRelevantFiles(ranked, {
      maxFiles,
      minScore,
      includeLowConfidence: options.includeLowConfidence === true,
    });
    const selected = selection.selected;
    const related = findRelatedTests(
      selected.map((entry) => entry.file),
      project.files,
      terms,
      { recentFiles: project.summary.git.recentFiles },
    );
    const riskAreas = selectRiskAreas(project.summary, terms, selected);
    const agentRules = readAgentRules(project.root, project.summary.existingAgentFiles);
    const protectedFiles = selectProtectedFiles(project.summary, project.files);
    const verification = verificationCommands(project.summary);
    const reusePatterns = buildReusePatterns(project.summary, project.files, terms);
    const sequence = buildImplementationSequence(project.summary, selected);

    const markdown = buildContextMarkdown({
      task,
      summary: project.summary,
      selected,
      possibleFiles: selection.possibleFiles,
      noStrongMatches: selection.noStrongMatches,
      minRelevanceScore: minScore,
      relatedTests: related.files.map((file) => ({
        path: file.relPath,
        reason: related.reasons.get(file.relPath) ?? "related test",
      })),
      rules: project.summary.conventions.rules,
      agentRules,
      reusePatterns,
      riskAreas,
      protectedFiles,
      verification,
      sequence,
      note: selection.note,
    });

    const slug = slugify(task);
    const outputPath = options.stdout
      ? null
      : toPosixPath(join(".archpilot", "generated", `${slug}.md`));
    if (!options.stdout) {
      writeGeneratedFile(join(project.root, outputPath as string), markdown);
    }

    const safeTask = redactText(task);
    const result: ContextResult = {
      ok: true,
      task: safeTask,
      outputPath,
      relevantFiles: selected.map(toFileResult),
      possibleFiles: selection.possibleFiles.map(toFileResult),
      noStrongMatches: selection.noStrongMatches,
      minRelevanceScore: minScore,
      relatedTests: related.files.map((file) => file.relPath),
      riskAreas: riskAreas.map((area) => area.label),
      maxFiles,
      provider: project.config.provider.name,
      ...(selection.note ? { note: redactText(selection.note) } : {}),
    };

    if (options.json) {
      printJson(result);
      return result;
    }
    if (options.stdout) {
      logger.raw(redactText(markdown));
      return result;
    }

    logger.success(
      selection.noStrongMatches
        ? "No strongly relevant files were found."
        : "Task context generated.",
    );
    logger.info("");
    logger.info(`Task: ${safeTask}`);
    if (selected.length > 0) {
      const counts = { high: 0, medium: 0, low: 0 };
      for (const entry of selected) counts[entry.confidence] += 1;
      logger.info(
        `Relevant files: ${selected.length} (high ${counts.high}, medium ${counts.medium}, low ${counts.low})`,
      );
    } else {
      logger.info("Relevant files: 0");
      logger.info(`Possible files for review: ${selection.possibleFiles.length} (low confidence)`);
    }
    logger.info(`Related tests: ${related.files.length}`);
    logger.info(
      `Risk areas: ${riskAreas.length > 0 ? riskAreas.map((area) => area.label).join(", ") : "none detected"}`,
    );
    logger.info(`Minimum relevance score: ${minScore}`);
    logger.info(`Provider: ${project.config.provider.name} (local only)`);
    logger.info("");
    logger.info(`Written to: ${outputPath}`);
    if (selection.note) logger.warn(`Note: ${selection.note}`);
    return result;
  } finally {
    project.index.close();
  }
}

export function projectOutputRoot(root: string): string {
  return archpilotPaths(root).generatedDir;
}

export function uniqueStrings(values: string[]): string[] {
  return uniqueSorted(values);
}
