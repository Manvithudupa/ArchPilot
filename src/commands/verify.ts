import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { archpilotPaths, loadConfig } from "../config/config.js";
import { createLogger, printJson } from "../output/logger.js";
import { getChangedFiles, getGitFileStatuses } from "../git/git.js";
import { isSupportedSourcePath } from "../parsers/language.js";
import { detectProject } from "../parsers/project.js";
import { findDuplicateFileNames, findDuplicateUtilities } from "../rules/duplicates.js";
import { createIgnoreMatcher } from "../scanner/ignore.js";
import type { Confidence, ProjectSummary } from "../types.js";
import { redactText } from "../security/redact.js";
import { openProject, resolveRoot } from "./shared.js";

export type FindingLevel = "error" | "warning" | "info";

export interface Finding {
  level: FindingLevel;
  check: string;
  message: string;
  evidence?: string[];
  confidence?: Confidence;
}

export interface VerifyOptions {
  cwd: string;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface VerifyResult {
  ok: boolean;
  exitCode: 0 | 1;
  errors: number;
  warnings: number;
  observations: number;
  findings: Finding[];
}

function finding(
  level: FindingLevel,
  check: string,
  message: string,
  evidence?: string[],
  confidence: Confidence = "medium",
): Finding {
  return {
    level,
    check,
    message,
    ...(evidence && evidence.length > 0 ? { evidence } : {}),
    confidence,
  };
}

export function exitCodeForFindings(findings: Finding[]): 0 | 1 {
  return findings.some((entry) => entry.level === "error") ? 1 : 0;
}

function classifyNaming(filePath: string): string {
  const name = (filePath.split("/").pop() ?? filePath).replace(/\.[^.]+$/, "");
  if (name.includes("-")) return "kebab-case";
  if (name.includes("_")) return "snake_case";
  if (/^[A-Z]/.test(name)) return "PascalCase";
  if (/[a-z][A-Z]/.test(name)) return "camelCase";
  return "lowercase";
}

function findDirectDatabaseAccess(root: string, summary: ProjectSummary): Finding[] {
  if (summary.serviceFiles.length === 0) return [];
  const findings: Finding[] = [];
  const databasePattern =
    /\b(?:prisma|knex|mongoose|drizzle|typeorm)\.[A-Za-z_]|new\s+Pool\s*\(|\.query\s*\(\s*[`'"]|\bsql`/;
  for (const route of summary.routeFiles.slice(0, 30)) {
    const absolute = join(root, route);
    try {
      if (!existsSync(absolute) || statSync(absolute).size > 512_000) continue;
      const content = readFileSync(absolute, "utf8");
      if (databasePattern.test(content)) {
        findings.push(
          finding(
            "warning",
            "route-database-access",
            "A route handler appears to access the database directly while a service layer exists.",
            [route],
          ),
        );
      }
    } catch {
      // A file that disappeared after analyze is reported by other checks.
    }
  }
  return findings;
}

function findMissingManifest(root: string, summary: ProjectSummary): Finding[] {
  const findings: Finding[] = [];
  const declaresNodeProject =
    summary.packageManager !== null ||
    summary.languages.some(
      (entry) => entry.language === "TypeScript" || entry.language === "JavaScript",
    );
  if (
    declaresNodeProject &&
    summary.manifests.includes("package.json") &&
    !existsSync(join(root, "package.json"))
  ) {
    findings.push(
      finding(
        "error",
        "required-manifest",
        "package.json was detected during analysis but is now missing.",
        ["package.json"],
      ),
    );
  }
  const paths = archpilotPaths(root);
  if (!existsSync(paths.config)) {
    findings.push(
      finding("error", "required-config", "The ArchPilot configuration file is missing.", [
        ".archpilot/config.json",
      ]),
    );
  }
  for (const [name, path] of [
    ["architecture-report", paths.architecture],
    ["conventions-report", paths.conventions],
  ] as const) {
    const relative = path.slice(root.length + 1).replace(/\\/g, "/");
    if (!existsSync(path)) {
      findings.push(
        finding("warning", name, "A generated report is missing. Run `archpilot analyze`.", [
          relative,
        ]),
      );
      continue;
    }
    try {
      readFileSync(path, "utf8");
    } catch {
      findings.push(
        finding("error", name, "A generated report exists but cannot be read.", [relative]),
      );
    }
  }
  return findings;
}

function findNewDependencies(root: string, summary: ProjectSummary, files: string[]): Finding[] {
  const findings: Finding[] = [];
  if (summary.manifests.length === 0) return findings;
  const project = detectProject(root, files);
  const previous = new Set(summary.dependencies.map((dependency) => dependency.name.toLowerCase()));
  const current = new Set(project.dependencies.map((dependency) => dependency.name.toLowerCase()));
  const added = [...current].filter((name) => !previous.has(name)).sort();
  const removed = [...previous].filter((name) => !current.has(name)).sort();
  if (added.length > 0) {
    findings.push(
      finding(
        "info",
        "new-dependencies",
        "Dependencies were added since the last analysis. Review them and run `archpilot analyze`.",
        added.slice(0, 12),
      ),
    );
  }
  if (removed.length > 0) {
    findings.push(
      finding(
        "info",
        "removed-dependencies",
        "Dependencies were removed since the last analysis. Run `archpilot analyze` to refresh the index.",
        removed.slice(0, 12),
      ),
    );
  }
  return findings;
}

function findNamingIssues(
  root: string,
  summary: ProjectSummary,
  files: ReturnType<typeof openProject>["files"],
): Finding[] {
  if (!summary.git.available) {
    return [
      finding("info", "naming", "Git data is unavailable, so new-file naming checks were skipped."),
    ];
  }
  const style = summary.conventions.namingStyle;
  if (!["kebab-case", "snake_case", "PascalCase", "camelCase", "lowercase"].includes(style)) {
    return [finding("info", "naming", "No dominant file naming style was detected.")];
  }
  const statuses = getGitFileStatuses(root);
  const violations: string[] = [];
  for (const [filePath, status] of statuses) {
    if (!status.startsWith("??")) continue;
    if (!isSupportedSourcePath(filePath)) continue;
    if (/(?:^|\/)(?:tests?|__tests__|spec)\//.test(filePath)) continue;
    const detected = classifyNaming(filePath);
    if (detected !== style) violations.push(`${filePath} (${detected})`);
  }
  if (violations.length === 0) {
    return [
      finding("info", "naming", `New source files follow the detected ${style} naming style.`),
    ];
  }
  if (files.length === 0) return [];
  return [
    finding(
      "warning",
      "naming",
      `New files do not follow the detected ${style} naming style.`,
      violations.slice(0, 5),
    ),
  ];
}

function findTestConventionIssues(
  root: string,
  summary: ProjectSummary,
  configIgnore: string[],
): Finding[] {
  const findings: Finding[] = [];
  if (summary.testFiles.length === 0) {
    if (summary.fileCounts.source > 0) {
      findings.push(
        finding("info", "tests", "No test files were detected. Test checks are limited."),
      );
    }
    return findings;
  }
  const matcher = createIgnoreMatcher(root, configIgnore);
  const ignoredTests = summary.testFiles.filter((testFile) => matcher.isIgnored(testFile, false));
  if (ignoredTests.length > 0) {
    findings.push(
      finding(
        "warning",
        "test-ignore",
        "Detected test files are ignored by the current ignore rules.",
        ignoredTests.slice(0, 5),
      ),
    );
  }
  if (!summary.conventions.commands.test) {
    findings.push(
      finding(
        "warning",
        "test-command",
        "Test files exist but no test command was detected in the project manifest.",
      ),
    );
  }
  return findings;
}

export function runVerify(options: VerifyOptions): VerifyResult {
  const logger = createLogger(options);
  const root = resolveRoot(options.cwd);
  const config = loadConfig(root);
  const project = openProject(options.cwd);
  const findings: Finding[] = [];

  try {
    const summary = project.summary;
    findings.push(...findMissingManifest(root, summary));
    findings.push(...findTestConventionIssues(root, summary, config.ignore));

    const changed = getChangedFiles(root);
    if (!summary.git.available && project.files.length > 0) {
      findings.push(
        finding("info", "git", "Git data is unavailable. Large-change checks were skipped."),
      );
    } else if (changed.length > 20) {
      findings.push(
        finding(
          "warning",
          "large-change-set",
          `Large change set detected (${changed.length} files). Review the diff for unrelated changes.`,
          changed.slice(0, 8),
        ),
      );
    } else if (changed.length > 5) {
      findings.push(
        finding(
          "info",
          "change-set",
          `${changed.length} files have uncommitted changes. Review the diff before you commit.`,
          changed.slice(0, 8),
        ),
      );
    }

    findings.push(...findNamingIssues(root, summary, project.files));
    findings.push(...findDirectDatabaseAccess(root, summary));
    findings.push(
      ...findNewDependencies(
        root,
        summary,
        project.files.map((file) => file.relPath),
      ),
    );

    const duplicateSymbols = findDuplicateUtilities(project.files);
    if (duplicateSymbols.length > 0) {
      findings.push(
        finding(
          "warning",
          "duplicate-utilities",
          "Possible duplicate utility exports were detected.",
          duplicateSymbols.map((duplicate) => `${duplicate.name}: ${duplicate.paths.join(", ")}`),
        ),
      );
    }
    const duplicateNames = findDuplicateFileNames(project.files);
    if (duplicateNames.length > 0) {
      findings.push(
        finding(
          "warning",
          "duplicate-file-names",
          "Multiple source files share the same file name.",
          duplicateNames.map((duplicate) => `${duplicate.name}: ${duplicate.paths.join(", ")}`),
        ),
      );
    }

    const commands = summary.conventions.commands;
    if (commands.test) {
      findings.push(finding("info", "test-command", `Test command: ${commands.test}`));
    }
    if (commands.lint) {
      findings.push(finding("info", "lint-command", `Lint command: ${commands.lint}`));
    } else if (summary.fileCounts.source > 0) {
      findings.push(finding("info", "lint-command", "No lint command was detected."));
    }
    if (commands.typecheck) {
      findings.push(
        finding("info", "typecheck-command", `Typecheck command: ${commands.typecheck}`),
      );
    } else if (summary.fileCounts.source > 0) {
      findings.push(finding("info", "typecheck-command", "No typecheck command was detected."));
    }

    const unsupported = summary.fileCounts.unsupported;
    if (unsupported > 0) {
      findings.push(
        finding(
          "info",
          "unsupported-files",
          `${unsupported} files use unsupported languages and were not checked.`,
        ),
      );
    }

    const safeFindings = findings.map((entry) => ({
      ...entry,
      message: redactText(entry.message),
      ...(entry.evidence ? { evidence: entry.evidence.map((value) => redactText(value)) } : {}),
    }));
    const errors = safeFindings.filter((entry) => entry.level === "error").length;
    const warnings = safeFindings.filter((entry) => entry.level === "warning").length;
    const observations = safeFindings.filter((entry) => entry.level === "info").length;
    const exitCode = exitCodeForFindings(safeFindings);

    const result: VerifyResult = {
      ok: errors === 0,
      exitCode,
      errors,
      warnings,
      observations,
      findings: safeFindings,
    };

    if (options.json) {
      printJson(result);
      return result;
    }

    logger.info("ArchPilot verification");
    logger.info("");
    if (safeFindings.length === 0) {
      logger.info("No findings.");
    }
    for (const entry of safeFindings) {
      const confidence = entry.confidence ? ` (confidence: ${entry.confidence})` : "";
      const label = `[${entry.level}]`;
      const line = `${label} ${entry.check}: ${entry.message}${confidence}`;
      if (entry.level === "error") logger.error(line);
      else if (entry.level === "warning") logger.warn(line);
      else logger.info(line);
      for (const evidence of entry.evidence ?? []) {
        logger.info(`  - ${evidence}`);
      }
    }
    logger.info("");
    logger.info(`Summary: ${errors} errors, ${warnings} warnings, ${observations} observations.`);
    logger.info(
      "ArchPilot checks are heuristic. They do not prove that code is secure, correct, or ready for production.",
    );
    logger.info(`Exit code: ${exitCode}`);
    return result;
  } finally {
    project.index.close();
  }
}
