import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { archpilotPaths, loadConfig, type ArchPilotConfig } from "../config/config.js";
import { CliError, IndexError } from "../errors.js";
import { findRepositoryRoot } from "../git/git.js";
import { openIndex } from "../indexer/openIndex.js";
import type { RepositoryIndex } from "../indexer/types.js";
import { loadSummary } from "../indexer/summaryStore.js";
import type { FileRecord, ProjectSummary } from "../types.js";
import { redactText } from "../security/redact.js";

export function resolveRoot(cwd: string): string {
  return findRepositoryRoot(cwd) ?? resolve(cwd);
}

export function ensureArchPilotDirectories(root: string): void {
  const paths = archpilotPaths(root);
  mkdirSync(paths.dir, { recursive: true });
  mkdirSync(paths.indexDir, { recursive: true });
  mkdirSync(paths.generatedDir, { recursive: true });
  mkdirSync(paths.reportsDir, { recursive: true });
}

export function writeGeneratedFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, redactText(content), "utf8");
}

export function parsePositiveInteger(
  value: string | undefined,
  optionName: string,
): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 200) {
    throw new CliError(`${optionName} must be an integer between 1 and 200.`, {
      exitCode: 2,
      hint: "Pass a whole number from 1 to 200.",
    });
  }
  return parsed;
}

export interface OpenedProject {
  root: string;
  config: ArchPilotConfig;
  summary: ProjectSummary;
  files: FileRecord[];
  index: RepositoryIndex;
}

export function openProject(cwd: string): OpenedProject {
  const root = resolveRoot(cwd);
  const config = loadConfig(root);
  const summary = loadSummary(root);
  if (!summary) {
    throw new IndexError(
      "No repository index found. ArchPilot has not analyzed this repository yet.",
      {
        hint: "Run `archpilot analyze` first.",
      },
    );
  }
  const paths = archpilotPaths(root);
  if (!existsSync(paths.database)) {
    throw new IndexError("The local index database is missing.", {
      hint: "Run `archpilot analyze` to rebuild the index.",
    });
  }
  let index: RepositoryIndex;
  try {
    index = openIndex(paths.database);
  } catch (error) {
    if (error instanceof IndexError) throw error;
    throw new IndexError(`The local index cannot be opened: ${(error as Error).message}`, {
      hint: "Run `archpilot analyze --full` to rebuild the index.",
      cause: error,
    });
  }
  const files = index.listFiles();
  return { root, config, summary, files, index };
}

export function relativeDisplay(root: string, absolutePath: string): string {
  return absolutePath
    .slice(root.length)
    .replace(/^[\\/]/, "")
    .replace(/\\/g, "/");
}

export function selectProtectedFiles(summary: ProjectSummary, files: FileRecord[]): string[] {
  const protectedPatterns =
    /(?:^|\/)(?:package\.json|tsconfig\.json|go\.mod|pyproject\.toml|docker-compose\.ya?ml|schema\.prisma|agents\.md|claude\.md)$|(?:^|\/)(?:migrations?|\.github\/workflows|prisma)\//i;
  const fromRisk = summary.highRiskPaths.filter((path) => protectedPatterns.test(path));
  const fromFiles = files
    .filter((file) => file.role === "config" || file.role === "manifest" || file.role === "model")
    .map((file) => file.relPath)
    .filter((path) => protectedPatterns.test(path));
  const fixed = [
    ".archpilot/config.json",
    "AGENTS.md",
    "package.json",
    "tsconfig.json",
    "prisma/schema.prisma",
  ];
  return [...new Set([...fromRisk, ...fromFiles, ...fixed])].sort().slice(0, 12);
}

export function verificationCommands(summary: ProjectSummary): string[] {
  const commands = [
    summary.conventions.commands.test,
    summary.conventions.commands.typecheck,
    summary.conventions.commands.lint,
    summary.conventions.commands.format,
    "archpilot verify",
  ].filter((command): command is string => typeof command === "string" && command.length > 0);
  return [...new Set(commands)];
}
