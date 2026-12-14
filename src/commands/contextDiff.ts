import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CliError } from "../errors.js";
import { createLogger, printJson } from "../output/logger.js";
import {
  buildSnapshot,
  buildTaskContext,
  contextSlugFile,
  type ContextSnapshot,
} from "../context/analysis.js";
import { redactText } from "../security/redact.js";
import { slugify } from "../utils/slug.js";
import { toPosixPath } from "../utils/text.js";
import { openProject, parsePositiveInteger, writeGeneratedFile } from "./shared.js";

export interface ContextDiffOptions {
  cwd: string;
  task: string;
  maxFiles?: string;
  stdout?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface ConfidenceChange {
  path: string;
  before: string;
  after: string;
}

export interface ContextDiffResult {
  ok: true;
  task: string;
  previousGeneratedAt: string;
  currentGeneratedAt: string;
  added: string[];
  removed: string[];
  confidenceChanges: ConfidenceChange[];
  domainChange: { before: string | null; after: string | null };
  riskChanges: { added: string[]; removed: string[] };
  verificationChanges: { added: string[]; removed: string[] };
  reviewAdded: string[];
  reviewRemoved: string[];
  outputPath: string | null;
}

function readSnapshot(root: string, slug: string): ContextSnapshot {
  const path = contextSlugFile(root, slug, "json");
  if (!existsSync(path)) {
    throw new CliError("No previous context snapshot was found for this task.", {
      exitCode: 2,
      hint: `Run \`archpilot context "${slug.replace(/-/g, " ")}"\` first, then change the repository and run context-diff.`,
    });
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as ContextSnapshot;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.readFirst)) {
      throw new Error("unsupported snapshot format");
    }
    return parsed;
  } catch (error) {
    throw new CliError(
      `The previous context snapshot is not readable: ${(error as Error).message}`,
      {
        exitCode: 2,
        hint: "Run `archpilot context` again to create a new snapshot.",
      },
    );
  }
}

function difference(before: string[], after: string[]): { added: string[]; removed: string[] } {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    added: after.filter((entry) => !beforeSet.has(entry)).sort(),
    removed: before.filter((entry) => !afterSet.has(entry)).sort(),
  };
}

export function diffSnapshots(
  previous: ContextSnapshot,
  current: ContextSnapshot,
): Omit<ContextDiffResult, "ok" | "task" | "outputPath"> {
  const before = new Map(previous.readFirst.map((entry) => [entry.path, entry]));
  const after = new Map(current.readFirst.map((entry) => [entry.path, entry]));
  const confidenceChanges: ConfidenceChange[] = [];
  for (const [path, entry] of before) {
    const next = after.get(path);
    if (next && next.confidence !== entry.confidence) {
      confidenceChanges.push({ path, before: entry.confidence, after: next.confidence });
    }
  }
  const risks = difference(previous.riskAreas, current.riskAreas);
  const verification = difference(previous.verification, current.verification);
  const review = difference(
    previous.review.map((entry) => entry.path),
    current.review.map((entry) => entry.path),
  );
  return {
    previousGeneratedAt: previous.generatedAt,
    currentGeneratedAt: current.generatedAt,
    added: current.readFirst
      .map((entry) => entry.path)
      .filter((path) => !before.has(path))
      .sort(),
    removed: previous.readFirst
      .map((entry) => entry.path)
      .filter((path) => !after.has(path))
      .sort(),
    confidenceChanges,
    domainChange: {
      before: previous.likelyDomain?.label ?? null,
      after: current.likelyDomain?.label ?? null,
    },
    riskChanges: risks,
    verificationChanges: verification,
    reviewAdded: review.added,
    reviewRemoved: review.removed,
  };
}

function buildDiffMarkdown(result: ContextDiffResult): string {
  const lines = [
    "# Context Diff",
    "",
    `Task: ${result.task}`,
    "",
    `Compared ${result.previousGeneratedAt} with ${result.currentGeneratedAt}.`,
    "",
    "## Read-first files",
    "",
    ...(result.added.length > 0
      ? result.added.map((path) => `- Added: \`${path}\``)
      : ["- No files were added to the read-first list."]),
    ...(result.removed.length > 0
      ? result.removed.map((path) => `- Removed: \`${path}\``)
      : ["- No files were removed from the read-first list."]),
    "",
    "## Confidence changes",
    "",
    ...(result.confidenceChanges.length > 0
      ? result.confidenceChanges.map(
          (entry) => `- \`${entry.path}\`: ${entry.before} -> ${entry.after}`,
        )
      : ["- No confidence changes."]),
    "",
    "## Domain interpretation",
    "",
    `- Before: ${result.domainChange.before ?? "not established"}`,
    `- After: ${result.domainChange.after ?? "not established"}`,
    "",
    "## Risk changes",
    "",
    ...(result.riskChanges.added.length > 0
      ? result.riskChanges.added.map((entry) => `- Added risk: ${entry}`)
      : ["- No risks were added."]),
    ...(result.riskChanges.removed.length > 0
      ? result.riskChanges.removed.map((entry) => `- Removed risk: ${entry}`)
      : ["- No risks were removed."]),
    "",
    "## Verification command changes",
    "",
    ...(result.verificationChanges.added.length > 0
      ? result.verificationChanges.added.map((entry) => `- Added: \`${entry}\``)
      : ["- No commands were added."]),
    ...(result.verificationChanges.removed.length > 0
      ? result.verificationChanges.removed.map((entry) => `- Removed: \`${entry}\``)
      : ["- No commands were removed."]),
    "",
    "## Review-only changes",
    "",
    ...(result.reviewAdded.length > 0
      ? result.reviewAdded.map((entry) => `- Added review candidate: \`${entry}\``)
      : ["- No review candidates were added."]),
    ...(result.reviewRemoved.length > 0
      ? result.reviewRemoved.map((entry) => `- Removed review candidate: \`${entry}\``)
      : ["- No review candidates were removed."]),
    "",
    "---",
    "",
    "This diff compares the last saved context snapshot with a fresh analysis. It does not change the snapshot.",
    "",
  ];
  return lines.join("\n");
}

export function runContextDiff(options: ContextDiffOptions): ContextDiffResult {
  const logger = createLogger(options);
  const task = options.task.trim();
  if (!task) {
    throw new CliError("A task description is required.", {
      exitCode: 2,
      hint: 'Example: archpilot context-diff "Add OAuth login"',
    });
  }
  const requestedMax = parsePositiveInteger(options.maxFiles, "--max-files");
  const project = openProject(options.cwd);
  try {
    const slug = slugify(task);
    const previous = readSnapshot(project.root, slug);
    const maxFiles = requestedMax ?? previous.budget.maxFiles;
    const analysis = buildTaskContext(project, task, { maxFiles });
    const current = buildSnapshot(analysis);
    const diff = diffSnapshots(previous, current);
    const outputPath = options.stdout
      ? null
      : toPosixPath(join(".archpilot", "generated", `context-diff-${slug}.md`));
    const result: ContextDiffResult = {
      ok: true,
      task: redactText(task),
      ...diff,
      outputPath,
    };
    if (!options.stdout && outputPath) {
      writeGeneratedFile(join(project.root, outputPath), buildDiffMarkdown(result));
    }
    if (options.json) {
      printJson(result);
      return result;
    }
    if (options.stdout) {
      logger.raw(buildDiffMarkdown(result));
      return result;
    }
    const changed =
      result.added.length +
      result.removed.length +
      result.confidenceChanges.length +
      result.riskChanges.added.length +
      result.riskChanges.removed.length +
      result.verificationChanges.added.length +
      result.verificationChanges.removed.length;
    logger.success(
      changed > 0 ? "Context changed since the last snapshot." : "No context changes detected.",
    );
    logger.info(`Added read-first: ${result.added.length}`);
    logger.info(`Removed read-first: ${result.removed.length}`);
    logger.info(`Confidence changes: ${result.confidenceChanges.length}`);
    logger.info(
      `Domain: ${result.domainChange.before ?? "not established"} -> ${result.domainChange.after ?? "not established"}`,
    );
    logger.info(
      `Risks added: ${result.riskChanges.added.length}; removed: ${result.riskChanges.removed.length}`,
    );
    logger.info(`Written to: ${outputPath}`);
    return result;
  } finally {
    project.index.close();
  }
}
