import { join } from "node:path";
import { CliError } from "../errors.js";
import { createLogger, printJson } from "../output/logger.js";
import {
  buildTaskContext,
  missingInformation,
  toContextFile,
  type ContextFileResult,
} from "../context/analysis.js";
import { redactText } from "../security/redact.js";
import type { Confidence } from "../types.js";
import { slugify } from "../utils/slug.js";
import { toPosixPath } from "../utils/text.js";
import { openProject, parsePositiveInteger, writeGeneratedFile } from "./shared.js";

export interface ReadinessOptions {
  cwd: string;
  task: string;
  maxFiles?: string;
  stdout?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface ReadinessResult {
  ok: true;
  task: string;
  score: number;
  confidence: Confidence;
  strongCoverage: string[];
  missingInformation: string[];
  likelyFiles: ContextFileResult[];
  missingTests: string[];
  missingRules: string[];
  ambiguousTerms: string[];
  riskyAreas: string[];
  recommendedNextStep: string;
  breakdown: Record<string, number>;
  outputPath: string | null;
}

function scoreReadiness(
  readFirstCount: number,
  domainConfidence: Confidence | null,
  testCount: number,
  ruleCount: number,
  verificationCount: number,
  interpretationConfidence: Confidence,
  ambiguityCount: number,
  hasTestCommand: boolean,
): { score: number; breakdown: Record<string, number> } {
  const breakdown: Record<string, number> = {};
  breakdown.files =
    readFirstCount >= 3 ? 30 : readFirstCount === 2 ? 22 : readFirstCount === 1 ? 12 : 0;
  breakdown.domain =
    domainConfidence === "high"
      ? 15
      : domainConfidence === "medium"
        ? 10
        : domainConfidence === "low"
          ? 5
          : 0;
  breakdown.tests = testCount >= 2 ? 20 : testCount === 1 ? 12 : 0;
  breakdown.rules = ruleCount >= 2 ? 15 : ruleCount === 1 ? 8 : 0;
  breakdown.verification = verificationCount >= 3 ? 10 : verificationCount >= 1 ? 6 : 0;
  breakdown.interpretation =
    interpretationConfidence === "high" ? 10 : interpretationConfidence === "medium" ? 7 : 3;
  const penalties =
    (ambiguityCount > 0 ? 5 : 0) + (!hasTestCommand ? 5 : 0) + (readFirstCount === 0 ? 10 : 0);
  breakdown.penalties = -penalties;
  const raw = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  return { score: Math.max(0, Math.min(100, raw)), breakdown };
}

function confidenceForScore(score: number, missing: string[]): Confidence {
  if (score >= 80 && missing.length <= 2) return "high";
  if (score >= 55) return "medium";
  return "low";
}

function buildReadinessMarkdown(result: ReadinessResult): string {
  const lines = [
    "# Agent Readiness",
    "",
    `> Is this repository sufficiently understood for an AI agent to start this task?`,
    "",
    `## ${result.task}`,
    "",
    `- Agent readiness: **${result.score}/100**`,
    `- Confidence: **${result.confidence}**`,
    "",
    "## Strong coverage",
    "",
    ...(result.strongCoverage.length > 0
      ? result.strongCoverage.map((entry) => `- ${entry}`)
      : ["- No strong coverage was found."]),
    "",
    "## Missing information",
    "",
    ...(result.missingInformation.length > 0
      ? result.missingInformation.map((entry) => `- ${entry}`)
      : ["- No major missing information was detected."]),
    "",
    "## Likely relevant files",
    "",
    ...(result.likelyFiles.length > 0
      ? result.likelyFiles.map(
          (file) =>
            `- \`${file.path}\` (${file.role}, confidence: ${file.confidence}, score: ${file.score})`,
        )
      : ["- No read-first files were found."]),
    "",
    "## Missing tests",
    "",
    ...(result.missingTests.length > 0
      ? result.missingTests.map((entry) => `- ${entry}`)
      : ["- No missing test information was detected."]),
    "",
    "## Missing project rules",
    "",
    ...(result.missingRules.length > 0
      ? result.missingRules.map((entry) => `- ${entry}`)
      : ["- No missing rule information was detected."]),
    "",
    "## Ambiguous task terms",
    "",
    ...(result.ambiguousTerms.length > 0
      ? result.ambiguousTerms.map((entry) => `- ${entry}`)
      : ["- No ambiguous terms were detected."]),
    "",
    "## Risky areas",
    "",
    ...(result.riskyAreas.length > 0
      ? result.riskyAreas.map((entry) => `- ${entry}`)
      : ["- No task-specific risk area was detected by the path heuristics."]),
    "",
    "## Recommended next step",
    "",
    result.recommendedNextStep,
    "",
    "## Score breakdown",
    "",
    ...Object.entries(result.breakdown).map(([name, value]) => `- ${name}: ${value}`),
    "",
    "---",
    "",
    "Readiness is a heuristic. It measures available evidence, not correctness or production safety.",
    "",
  ];
  return lines.join("\n");
}

export function runReadiness(options: ReadinessOptions): ReadinessResult {
  const logger = createLogger(options);
  const task = options.task.trim();
  if (!task) {
    throw new CliError("A task description is required.", {
      exitCode: 2,
      hint: 'Example: archpilot readiness "Add OAuth login"',
    });
  }
  const requestedMax = parsePositiveInteger(options.maxFiles, "--max-files");
  const project = openProject(options.cwd);
  try {
    const maxFiles = requestedMax ?? project.config.output.maxContextFiles;
    const analysis = buildTaskContext(project, task, { maxFiles });
    const missing = missingInformation(analysis);
    const { score, breakdown } = scoreReadiness(
      analysis.selection.readFirst.length,
      analysis.likelyDomain?.confidence ?? null,
      analysis.relatedTests.length,
      analysis.summary.conventions.rules.length,
      analysis.verification.length,
      analysis.interpretation.confidence,
      analysis.interpretation.ambiguity.length,
      Boolean(analysis.summary.conventions.commands.test),
    );
    const strongCoverage = [
      ...analysis.selection.readFirst
        .slice(0, 4)
        .map((entry) => `${entry.file.relPath}: ${entry.reasons[0] ?? "task-specific evidence"}`),
      ...(analysis.likelyDomain
        ? [
            `${analysis.likelyDomain.label} domain: ${analysis.likelyDomain.evidence
              .slice(0, 3)
              .map((entry) => entry.path)
              .join(", ")}`,
          ]
        : []),
      ...(analysis.relatedTests.length > 0
        ? [`Related tests: ${analysis.relatedTests.map((entry) => entry.path).join(", ")}`]
        : []),
    ];
    const missingTests =
      analysis.relatedTests.length === 0 ? ["No directly related test file was found."] : [];
    const missingRules =
      analysis.summary.conventions.rules.length === 0
        ? ["No repository rules with evidence were detected."]
        : [];
    const riskyAreas = [
      ...analysis.riskAreas.map((area) => area.label),
      ...analysis.interpretation.constraints.map((constraint) => constraint.text),
    ];
    const first = analysis.selection.readFirst[0]?.file.relPath;
    const recommendedNextStep = first
      ? `Inspect \`${first}\` before implementation, then confirm the related tests and constraints.`
      : "Add a task-specific file, symbol, or route name, or inspect the review candidates manually.";
    const result: ReadinessResult = {
      ok: true,
      task: redactText(task),
      score,
      confidence: confidenceForScore(score, missing),
      strongCoverage,
      missingInformation: missing,
      likelyFiles: analysis.selection.readFirst.map(toContextFile),
      missingTests,
      missingRules,
      ambiguousTerms: analysis.interpretation.ambiguity,
      riskyAreas: [...new Set(riskyAreas)],
      recommendedNextStep,
      breakdown,
      outputPath: options.stdout
        ? null
        : toPosixPath(join(".archpilot", "generated", `readiness-${slugify(task)}.md`)),
    };
    if (!options.stdout && result.outputPath) {
      writeGeneratedFile(join(project.root, result.outputPath), buildReadinessMarkdown(result));
    }
    if (options.json) {
      printJson(result);
      return result;
    }
    if (options.stdout) {
      logger.raw(buildReadinessMarkdown(result));
      return result;
    }
    logger.success(`Agent readiness: ${result.score}/100`);
    logger.info(`Confidence: ${result.confidence}`);
    logger.info("");
    logger.info("Strong coverage:");
    for (const entry of strongCoverage.slice(0, 5)) logger.info(`  - ${entry}`);
    logger.info("");
    logger.info("Missing information:");
    for (const entry of missing.slice(0, 6)) logger.info(`  - ${entry}`);
    logger.info("");
    logger.info(`Recommendation: ${recommendedNextStep}`);
    logger.info(`Written to: ${result.outputPath}`);
    logger.info("Readiness is a heuristic, not a guarantee of correctness.");
    return result;
  } finally {
    project.index.close();
  }
}
