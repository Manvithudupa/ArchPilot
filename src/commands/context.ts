import { join } from "node:path";
import { CliError } from "../errors.js";
import { createLogger, printJson } from "../output/logger.js";
import { buildContextMarkdown } from "../reports/context.js";
import { redactText } from "../security/redact.js";
import type { Confidence, TaskInterpretation } from "../types.js";
import { slugify } from "../utils/slug.js";
import { toPosixPath, uniqueSorted } from "../utils/text.js";
import {
  buildSnapshot,
  buildTaskContext,
  contextSlugFile,
  toContextFile,
  type ContextFileResult,
} from "../context/analysis.js";
import {
  openProject,
  parsePositiveInteger,
  writeGeneratedFile,
  type OpenedProject,
} from "./shared.js";

export type { ContextFileResult } from "../context/analysis.js";

export interface ContextOptions {
  cwd: string;
  task: string;
  maxFiles?: string;
  stdout?: boolean;
  includeLowConfidence?: boolean;
  showExcluded?: boolean;
  explain?: boolean;
  noFeedback?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
  quiet?: boolean;
}

export interface ContextResult {
  ok: true;
  task: string;
  outputPath: string | null;
  snapshotPath: string | null;
  interpretation: TaskInterpretation;
  likelyDomain: {
    id: string;
    label: string;
    confidence: Confidence;
    evidence: { path: string; reason: string }[];
  } | null;
  relevantFiles: ContextFileResult[];
  readFirstFiles: ContextFileResult[];
  reviewFiles: ContextFileResult[];
  possibleFiles: ContextFileResult[];
  unrelatedCount: number;
  noStrongMatches: boolean;
  minRelevanceScore: number;
  relatedTests: string[];
  riskAreas: string[];
  maxFiles: number;
  budget: {
    maxFiles: number;
    selected: number;
    review: number;
    excludedLowConfidence: number;
  };
  provider: string;
  note?: string;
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
    const analysis = buildTaskContext(project, task, {
      maxFiles,
      includeLowConfidence: options.includeLowConfidence === true,
    });
    const markdown = buildContextMarkdown({
      analysis,
      showExcluded: options.showExcluded === true,
      explain: options.explain === true,
      ...(analysis.selection.note ? { note: analysis.selection.note } : {}),
    });

    const slug = slugify(task);
    const outputPath = options.stdout
      ? null
      : toPosixPath(join(".archpilot", "generated", `context-${slug}.md`));
    const snapshotPath = options.stdout
      ? null
      : toPosixPath(join(".archpilot", "generated", `context-${slug}.json`));
    if (!options.stdout && outputPath && snapshotPath) {
      writeGeneratedFile(join(project.root, outputPath), markdown);
      writeGeneratedFile(
        join(project.root, snapshotPath),
        `${JSON.stringify(buildSnapshot(analysis), null, 2)}\n`,
      );
    }

    const safeTask = redactText(task);
    const relatedTests = analysis.relatedTests.map((entry) => entry.path);
    const result: ContextResult = {
      ok: true,
      task: safeTask,
      outputPath,
      snapshotPath,
      interpretation: analysis.interpretation,
      likelyDomain: analysis.likelyDomain
        ? {
            id: analysis.likelyDomain.id,
            label: analysis.likelyDomain.label,
            confidence: analysis.likelyDomain.confidence,
            evidence: analysis.likelyDomain.evidence,
          }
        : null,
      relevantFiles: analysis.selection.selected.map(toContextFile),
      readFirstFiles: analysis.selection.readFirst.map(toContextFile),
      reviewFiles: analysis.selection.possibleFiles.map(toContextFile),
      possibleFiles: analysis.selection.possibleFiles.map(toContextFile),
      unrelatedCount: analysis.selection.unrelated.length,
      noStrongMatches: analysis.selection.noStrongMatches,
      minRelevanceScore: project.config.ranking.minRelevanceScore,
      relatedTests,
      riskAreas: analysis.riskAreas.map((area) => area.label),
      maxFiles,
      budget: {
        maxFiles,
        selected: analysis.selection.selected.length,
        review: analysis.selection.possibleFiles.length,
        excludedLowConfidence: analysis.selection.excludedLowConfidence,
      },
      provider: project.config.provider.name,
      ...(analysis.selection.note ? { note: redactText(analysis.selection.note) } : {}),
    };

    if (options.json) {
      printJson(result);
      return result;
    }
    if (options.stdout) {
      logger.raw(redactText(markdown));
      return result;
    }

    const domainLabel =
      analysis.likelyDomain?.label ?? analysis.interpretation.domainLabels[0] ?? "not established";
    const domainConfidence = analysis.likelyDomain?.confidence ?? "low";
    const counts = { high: 0, medium: 0, low: 0 };
    for (const entry of analysis.selection.readFirst) counts[entry.confidence] += 1;
    const contextConfidence = counts.high > 0 ? "high" : counts.medium > 0 ? "medium" : "low";

    logger.success(
      analysis.selection.noStrongMatches
        ? "No strongly relevant files were found."
        : "Task context generated.",
    );
    logger.info("");
    logger.info(
      `Task understood as: ${analysis.interpretation.action} ${analysis.interpretation.domainLabels[0]?.toLowerCase() ?? "repository change"}`,
    );
    logger.info(`Likely domain: ${domainLabel} (${domainConfidence})`);
    logger.info(`Read first: ${analysis.selection.readFirst.length} files`);
    logger.info(`Review: ${analysis.selection.possibleFiles.length} files`);
    logger.info(`Confidence: ${contextConfidence}`);
    logger.info(`Related tests: ${relatedTests.length}`);
    logger.info(
      `Risk areas: ${analysis.riskAreas.length > 0 ? analysis.riskAreas.map((area) => area.label).join(", ") : "none detected"}`,
    );
    logger.info(
      `Budget: ${maxFiles} files; excluded low confidence: ${analysis.selection.excludedLowConfidence}`,
    );
    if (options.verbose) {
      logger.debug(
        `Minimum score: ${project.config.ranking.minRelevanceScore}; domains: ${analysis.clusters.length}; provider: ${project.config.provider.name}`,
      );
    }
    logger.info("");
    logger.info(`Written to: ${outputPath}`);
    if (analysis.selection.note) logger.warn(`Note: ${analysis.selection.note}`);
    const canPrompt =
      project.config.feedback.enabled &&
      options.noFeedback !== true &&
      process.stdin.isTTY === true &&
      process.stdout.isTTY === true;
    if (canPrompt) {
      logger.info(
        "Feedback: archpilot feedback helpful | not-helpful | wrong-files | missing-files",
      );
      logger.info("Disable this prompt with --no-feedback or feedback.enabled=false.");
    }
    return result;
  } finally {
    project.index.close();
  }
}

export function projectOutputRoot(root: string): string {
  return join(root, ".archpilot", "generated");
}

export function uniqueStrings(values: string[]): string[] {
  return uniqueSorted(values);
}

export function contextPathsForTask(root: string, task: string) {
  const slug = slugify(task);
  return {
    markdown: contextSlugFile(root, slug, "md"),
    snapshot: contextSlugFile(root, slug, "json"),
  };
}

export type { OpenedProject };
