import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { archpilotPaths, loadConfig } from "../config/config.js";
import { IndexError } from "../errors.js";
import { getGitFileStatuses, getGitSummary } from "../git/git.js";
import { openIndex } from "../indexer/openIndex.js";
import type { RepositoryIndex } from "../indexer/types.js";
import { saveSummary } from "../indexer/summaryStore.js";
import { createLogger, printJson } from "../output/logger.js";
import {
  detectRole,
  isSupportedSource,
  isTestFile,
  sourceBaseName,
  testBaseName,
} from "../parsers/language.js";
import { detectProject } from "../parsers/project.js";
import { parseSource } from "../parsers/source.js";
import { buildAgentsMarkdown } from "../reports/agents.js";
import { buildArchitectureReport } from "../reports/architecture.js";
import { buildConventionsReport } from "../reports/conventions.js";
import { listAgentFiles } from "../rules/agentFiles.js";
import { walkRepository } from "../scanner/scan.js";
import { redactText, safeExcerpt } from "../security/redact.js";
import { buildProjectSummary, displayLanguage } from "../summary/build.js";
import type { FileRecord, ScannedFile } from "../types.js";
import { sha256 } from "../utils/text.js";
import { VERSION } from "../version.js";
import { ensureArchPilotDirectories, resolveRoot, writeGeneratedFile } from "./shared.js";

export interface AnalyzeOptions {
  cwd: string;
  full?: boolean;
  quiet?: boolean;
  writeAgents?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface AnalyzeResult {
  ok: true;
  root: string;
  durationMs: number;
  detected: {
    languages: string[];
    frameworks: string[];
    testFrameworks: string[];
    packageManager: string | null;
  };
  counts: {
    indexed: number;
    source: number;
    tests: number;
    routes: number;
    dependencies: number;
    scripts: number;
    reused: number;
    removed: number;
    unsupported: number;
    ignoredFiles: number;
    sensitiveFiles: number;
    parseErrors: number;
  };
  generated: string[];
  agentsAction: "created" | "updated" | "existing-file-copy" | "generated-copy" | "disabled";
  agentsPath: string | null;
  warnings: string[];
  provider: string;
  archpilotVersion: string;
}

const ARCHPILOT_AGENTS_MARKER = "<!-- archpilot:generated -->";

function isArchPilotGeneratedAgents(root: string): boolean {
  const path = join(root, "AGENTS.md");
  if (!existsSync(path)) return false;
  try {
    if (statSync(path).size > 500_000) return false;
    return readFileSync(path, "utf8").slice(0, 2000).includes(ARCHPILOT_AGENTS_MARKER);
  } catch {
    return false;
  }
}

function buildFileRecord(
  scanned: ScannedFile,
  maxBytes: number,
  full: boolean,
  existing: FileRecord | undefined,
  gitStatus: string | null,
): { record: FileRecord; reused: boolean } {
  const unchanged =
    !full &&
    existing !== undefined &&
    existing.size === scanned.size &&
    Math.abs(existing.mtimeMs - scanned.mtimeMs) < 1 &&
    existing.language === scanned.language;

  if (unchanged) {
    return { record: { ...existing, gitStatus }, reused: true };
  }

  const role = detectRole(scanned.relPath);
  const isTest = isTestFile(scanned.relPath);
  const base: FileRecord = {
    relPath: scanned.relPath,
    absPath: scanned.absPath,
    language: scanned.language,
    size: scanned.size,
    mtimeMs: scanned.mtimeMs,
    hash: "",
    imports: [],
    exports: [],
    symbols: [],
    role,
    isTest,
    testAssociation: [],
    flags: {},
    gitStatus,
    excerpt: "",
    parseError: false,
  };

  if (!scanned.contentReadable) {
    if (scanned.size > maxBytes) base.flags.skippedTooLarge = true;
    return { record: base, reused: false };
  }

  let content: string;
  try {
    content = readFileSync(scanned.absPath, "utf8");
  } catch {
    base.flags.readError = true;
    base.parseError = true;
    return { record: base, reused: false };
  }

  base.hash = sha256(content);
  base.excerpt = safeExcerpt(content);
  if (isSupportedSource(scanned.language)) {
    const parsed = parseSource(content, scanned.language);
    base.imports = parsed.imports;
    base.exports = parsed.exports;
    base.symbols = parsed.symbols;
    base.flags = parsed.flags;
    base.parseError = parsed.parseError;
  }
  return { record: base, reused: false };
}

function associateTests(records: FileRecord[]): void {
  const testsByBase = new Map<string, string[]>();
  for (const record of records) {
    if (!record.isTest) continue;
    const base = testBaseName(record.relPath).toLowerCase();
    const existing = testsByBase.get(base) ?? [];
    existing.push(record.relPath);
    testsByBase.set(base, existing);
  }
  for (const record of records) {
    if (record.isTest) continue;
    const base = sourceBaseName(record.relPath).toLowerCase();
    if (base.length < 3) continue;
    record.testAssociation = [...(testsByBase.get(base) ?? [])].sort().slice(0, 5);
  }
}

export function runAnalyze(options: AnalyzeOptions): AnalyzeResult {
  const started = Date.now();
  const logger = createLogger({ ...options, json: options.json });
  const root = resolveRoot(options.cwd);
  const config = loadConfig(root);
  const paths = archpilotPaths(root);
  ensureArchPilotDirectories(root);

  if (!options.quiet && !options.json) {
    logger.info("ArchPilot is analyzing your repository...");
    if (config.provider.name !== "none") {
      logger.warn(
        `Provider "${config.provider.name}" is configured, but analyze does not send repository data to a provider.`,
      );
    }
  }

  let index: RepositoryIndex;
  try {
    index = openIndex(paths.database);
  } catch (error) {
    throw new IndexError(`Cannot open the local index: ${(error as Error).message}`, {
      hint: "Check write permissions for .archpilot/index/, then run `archpilot analyze --full`.",
      cause: error,
    });
  }

  const warnings: string[] = [];
  try {
    const existingFiles = new Map(index.listFiles().map((file) => [file.relPath, file]));
    let scan = walkRepository(root, config);
    const includedSource = scan.files.filter(
      (file) => file.isIncluded && isSupportedSource(file.language),
    );
    if (
      includedSource.length === 0 &&
      scan.files.some((file) => !file.isIncluded && isSupportedSource(file.language))
    ) {
      scan = walkRepository(root, config, { forceIncludeAll: true });
      warnings.push(
        "The include patterns matched no source files, so ArchPilot scanned all supported source files. Adjust `include` in .archpilot/config.json if this is unexpected.",
      );
    }

    const toIndex = scan.files.filter((file) => file.isIncluded);
    const gitStatuses = getGitFileStatuses(root);
    const records: FileRecord[] = [];
    let reused = 0;
    for (const scanned of toIndex) {
      const result = buildFileRecord(
        scanned,
        config.maxFileSizeKb * 1024,
        options.full === true,
        existingFiles.get(scanned.relPath),
        gitStatuses.get(scanned.relPath) ?? null,
      );
      if (result.reused) reused += 1;
      records.push(result.record);
    }
    associateTests(records);

    index.upsertFiles(records);
    const removed = index.removeFilesExcept(new Set(records.map((record) => record.relPath)));
    index.setMeta("archpilot_version", VERSION);
    index.setMeta("generated_at", new Date().toISOString());

    const isGeneratedAgents = isArchPilotGeneratedAgents(root);
    const agentFiles = listAgentFiles(root).filter(
      (file) => !(file === "AGENTS.md" && isGeneratedAgents),
    );
    const project = detectProject(
      root,
      toIndex.map((file) => file.relPath),
    );
    const generatedAt = new Date().toISOString();
    const summary = buildProjectSummary({
      root,
      files: records,
      scanStats: scan.stats,
      project,
      git: getGitSummary(root),
      existingAgentFiles: agentFiles,
      generatedAt,
      config,
    });

    saveSummary(root, summary);
    const architecture = buildArchitectureReport(summary, records);
    const conventions = buildConventionsReport(summary);
    writeGeneratedFile(paths.architecture, architecture);
    writeGeneratedFile(paths.conventions, conventions);

    const generated = [".archpilot/reports/architecture.md", ".archpilot/reports/conventions.md"];
    let agentsAction: AnalyzeResult["agentsAction"] = "disabled";
    let agentsPath: string | null = null;
    const rootAgents = join(root, "AGENTS.md");
    const writeRootAgents = options.writeAgents === true || config.output.writeAgentsFile;
    if (writeRootAgents && !existsSync(rootAgents)) {
      const agentsMarkdown = buildAgentsMarkdown(summary);
      writeGeneratedFile(rootAgents, agentsMarkdown);
      agentsAction = "created";
      agentsPath = "AGENTS.md";
      generated.push("AGENTS.md");
    } else if (writeRootAgents && isGeneratedAgents) {
      const agentsMarkdown = buildAgentsMarkdown(summary);
      writeGeneratedFile(rootAgents, agentsMarkdown);
      agentsAction = "updated";
      agentsPath = "AGENTS.md";
      generated.push("AGENTS.md");
    } else {
      const generatedAgentsMarkdown = buildAgentsMarkdown(summary);
      writeGeneratedFile(join(paths.generatedDir, "AGENTS.md"), generatedAgentsMarkdown);
      agentsAction = existsSync(rootAgents) ? "existing-file-copy" : "generated-copy";
      agentsPath = ".archpilot/generated/AGENTS.md";
      generated.push(".archpilot/generated/AGENTS.md");
      if (existsSync(rootAgents) && !isGeneratedAgents) {
        warnings.push(
          "AGENTS.md already exists, so ArchPilot did not modify it. The generated copy is at .archpilot/generated/AGENTS.md.",
        );
      } else if (existsSync(rootAgents) && isGeneratedAgents) {
        warnings.push(
          "Root AGENTS.md was not updated because output.writeAgentsFile is false. The generated copy is at .archpilot/generated/AGENTS.md. Pass --write-agents or enable the option to update it.",
        );
      }
    }

    warnings.push(...scan.notes);
    if (summary.fileCounts.parseErrors > 0) {
      warnings.push(
        `${summary.fileCounts.parseErrors} files could not be fully parsed; metadata was still indexed.`,
      );
    }
    if (records.length > 20_000) {
      warnings.push(
        `This repository has ${records.length} indexed files. Context and readiness stay within the configured file budget, but a full analysis can take a while. Use incremental analysis after the first run.`,
      );
    }

    const durationMs = Date.now() - started;
    const safeWarnings = warnings.map((warning) => redactText(warning));
    const result: AnalyzeResult = {
      ok: true,
      root,
      durationMs,
      detected: {
        languages: summary.languages.map((entry) => entry.language),
        frameworks: summary.frameworks,
        testFrameworks: summary.testFrameworks,
        packageManager: summary.packageManager,
      },
      counts: {
        indexed: records.length,
        source: summary.fileCounts.source,
        tests: summary.fileCounts.tests,
        routes: summary.routeFiles.length,
        dependencies: summary.dependencies.length,
        scripts: Object.keys(summary.scripts).length,
        reused,
        removed,
        unsupported: scan.stats.unsupported,
        ignoredFiles: scan.stats.ignoredFiles,
        sensitiveFiles: scan.stats.sensitive,
        parseErrors: summary.fileCounts.parseErrors,
      },
      generated,
      agentsAction,
      agentsPath,
      warnings: safeWarnings,
      provider: config.provider.name,
      archpilotVersion: VERSION,
    };

    if (options.json) {
      printJson(result);
      return result;
    }

    if (!options.quiet) {
      const detected = [
        ...summary.languages.map((entry) => displayLanguage(entry.language)),
        ...summary.frameworks,
        ...summary.testFrameworks,
      ].filter((value, position, values) => values.indexOf(value) === position);
      logger.info(
        `Detected: ${detected.length > 0 ? detected.join(", ") : "no supported source languages"}`,
      );
      logger.info(`Scanned: ${summary.fileCounts.source} source files`);
      logger.info(`Found: ${summary.fileCounts.tests} test files`);
      logger.info(`Found: ${summary.routeFiles.length} likely API routes`);
      logger.info(
        `Found: ${Object.keys(summary.scripts).length + summary.dependencies.length} package scripts and dependencies`,
      );
      const ignoredTop = [
        ...new Set(scan.stats.ignoredDirectories.filter((entry) => !entry.includes("/"))),
      ];
      logger.info(
        `Ignored: ${ignoredTop.length > 0 ? ignoredTop.join(", ") : "no matching directories"}`,
      );
      if (safeWarnings.length > 0) {
        for (const warning of safeWarnings) logger.warn(`Warning: ${warning}`);
      }
      logger.info("Generated:");
    }

    for (const file of generated) {
      logger.info(`  ${file}`);
    }
    if (agentsAction === "existing-file-copy") {
      logger.warn("AGENTS.md already exists. The generated copy was not merged into it.");
    } else if (agentsAction === "generated-copy") {
      logger.info(
        "AGENTS.md was not written at the repository root; the generated copy is in .archpilot/generated/.",
      );
    }
    logger.success(`Analysis completed in ${(durationMs / 1000).toFixed(1)}s.`);
    if (options.quiet) {
      logger.info(`Indexed ${records.length} files. Reports: .archpilot/reports/`);
    }
    return result;
  } finally {
    index.close();
  }
}
