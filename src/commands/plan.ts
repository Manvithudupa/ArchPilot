import { join } from "node:path";
import { CliError } from "../errors.js";
import { createLogger, printJson } from "../output/logger.js";
import { baseName } from "../parsers/language.js";
import { findRelatedTests, rankFiles } from "../ranking/rank.js";
import { tokenizeTask } from "../ranking/tokenize.js";
import { buildPlanMarkdown } from "../reports/plan.js";
import { findDuplicateUtilities } from "../rules/duplicates.js";
import { redactText } from "../security/redact.js";
import type { ProjectSummary, RankedFile } from "../types.js";
import { slugify } from "../utils/slug.js";
import { toPosixPath } from "../utils/text.js";
import {
  backfillRelevantFiles,
  buildImplementationSequence,
  buildReusePatterns,
  selectRiskAreas,
} from "./context.js";
import {
  openProject,
  parsePositiveInteger,
  selectProtectedFiles,
  verificationCommands,
  writeGeneratedFile,
} from "./shared.js";

export interface PlanOptions {
  cwd: string;
  task: string;
  maxFiles?: string;
  stdout?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface PlanResult {
  ok: true;
  task: string;
  outputPath: string | null;
  intent: string;
  likelyFiles: { path: string; role: string; score: number; reasons: string[] }[];
  reviewFiles: string[];
  relatedTests: string[];
  configFiles: string[];
  duplicateUtilities: { name: string; paths: string[] }[];
  riskAreas: string[];
  maxFiles: number;
  sourceFilesModified: false;
}

function findReviewFiles(files: ReturnType<typeof openProject>["files"], selected: RankedFile[]): string[] {
  const selectedBases = new Set(
    selected.map((entry) => baseName(entry.file.relPath).replace(/\.[^.]+$/, "")),
  );
  const selectedPaths = new Set(selected.map((entry) => entry.file.relPath));
  const review = new Set<string>();
  for (const file of files) {
    if (selectedPaths.has(file.relPath) || file.isTest) continue;
    if (
      file.imports.some((specifier) => {
        const base = specifier.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "";
        return selectedBases.has(base) || selected.some((entry) => specifier.includes(entry.file.relPath));
      })
    ) {
      review.add(file.relPath);
    }
  }
  return [...review].sort().slice(0, 8);
}

function findConfigFiles(
  summary: ProjectSummary,
  files: ReturnType<typeof openProject>["files"],
  terms: ReturnType<typeof tokenizeTask>,
  selected: RankedFile[],
): string[] {
  const selectedDirs = new Set(
    selected.map((entry) => entry.file.relPath.split("/").slice(0, 2).join("/")),
  );
  const candidates = files
    .filter((file) => file.role === "config" || file.role === "manifest" || file.role === "model")
    .filter((file) => {
      const lower = file.relPath.toLowerCase();
      const tokenMatch = [...terms.tokens].some((token) => lower.includes(token));
      const directoryMatch = selectedDirs.has(file.relPath.split("/").slice(0, 2).join("/"));
      return tokenMatch || directoryMatch || file.role === "model";
    })
    .map((file) => file.relPath);
  return [...new Set([...summary.manifests, ...candidates])].sort().slice(0, 8);
}

export function runPlan(options: PlanOptions): PlanResult {
  const logger = createLogger(options);
  const task = options.task.trim();
  if (!task) {
    throw new CliError("A task description is required.", {
      hint: 'Example: archpilot plan "Refactor the payment service"',
    });
  }
  const requestedMax = parsePositiveInteger(options.maxFiles, "--max-files");
  const project = openProject(options.cwd);
  try {
    const maxFiles = requestedMax ?? project.config.output.maxContextFiles;
    const terms = tokenizeTask(task);
    const ranked = rankFiles(project.files, terms, {
      recentFiles: project.summary.git.recentFiles,
      frameworks: project.summary.frameworks,
    });
    const { selected: likelyFiles } = backfillRelevantFiles(
      ranked,
      project.files,
      project.summary,
      maxFiles,
    );
    const related = findRelatedTests(
      likelyFiles.map((entry) => entry.file),
      project.files,
      terms,
      { recentFiles: project.summary.git.recentFiles },
    );
    const reviewFiles = findReviewFiles(project.files, likelyFiles);
    const configFiles = findConfigFiles(project.summary, project.files, terms, likelyFiles);
    const duplicates = [
      ...findDuplicateUtilities(project.files),
    ];
    const riskAreas = selectRiskAreas(project.summary, terms, likelyFiles);
    const protectedFiles = selectProtectedFiles(project.summary, project.files);
    const verification = verificationCommands(project.summary);
    const sequence = buildImplementationSequence(project.summary, likelyFiles, "plan");
    const reusePatterns = buildReusePatterns(project.summary, project.files, terms, "plan");

    const markdown = buildPlanMarkdown({
      task,
      intent: terms.intent,
      terms: [...terms.tokens],
      summary: project.summary,
      likelyFiles,
      reviewFiles,
      relatedTests: related.files.map((file) => ({
        path: file.relPath,
        reason: related.reasons.get(file.relPath) ?? "related test",
      })),
      configFiles,
      boundaries: project.summary.layers,
      duplicates,
      riskAreas,
      protectedFiles,
      sequence,
      verification,
    });

    const outputPath = options.stdout
      ? null
      : toPosixPath(join(".archipilot", "generated", `plan-${slugify(task)}.md`));
    if (!options.stdout) {
      writeGeneratedFile(join(project.root, outputPath as string), markdown);
    }

    const safeTask = redactText(task);
    const result: PlanResult = {
      ok: true,
      task: safeTask,
      outputPath,
      intent: terms.intent,
      likelyFiles: likelyFiles.map((entry) => ({
        path: entry.file.relPath,
        role: entry.file.role,
        score: Math.round(entry.score * 100) / 100,
        reasons: entry.reasons,
      })),
      reviewFiles,
      relatedTests: related.files.map((file) => file.relPath),
      configFiles,
      duplicateUtilities: duplicates,
      riskAreas: riskAreas.map((area) => area.label),
      maxFiles,
      sourceFilesModified: false,
    };

    if (options.json) {
      printJson(result);
      return result;
    }
    if (options.stdout) {
      logger.raw(redactText(markdown));
      return result;
    }

    logger.success("Change impact plan generated.");
    logger.info("");
    logger.info(`Task: ${safeTask}`);
    logger.info(`Estimated intent: ${terms.intent}`);
    logger.info(`Likely affected files: ${likelyFiles.length}`);
    logger.info(`Related tests: ${related.files.length}`);
    logger.info(`Risk areas: ${riskAreas.length > 0 ? riskAreas.map((area) => area.label).join(", ") : "none detected"}`);
    logger.info(`Duplicated utility names: ${duplicates.length}`);
    logger.info("");
    logger.info(`Written to: ${outputPath}`);
    logger.info("No source files were modified.");
    if (reusePatterns.length > 0) {
      logger.debug(`Reuse candidates: ${reusePatterns.length}`);
    }
    return result;
  } finally {
    project.index.close();
  }
}
