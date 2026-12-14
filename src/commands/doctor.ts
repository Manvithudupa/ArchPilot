import { existsSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  archpilotPaths,
  findLegacyDirectory,
  legacyMigrationMessage,
  loadConfig,
  type ArchPilotConfig,
} from "../config/config.js";
import { IndexError } from "../errors.js";
import { getGitSummary, isGitAvailable, findRepositoryRoot } from "../git/git.js";
import { openIndex } from "../indexer/openIndex.js";
import { createLogger, printJson } from "../output/logger.js";
import { getProviderStatus } from "../providers/index.js";
import { redactText } from "../security/redact.js";
import { VERSION } from "../version.js";
import { resolveRoot } from "./shared.js";

export interface DoctorOptions {
  cwd: string;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export type CheckStatus = "ok" | "warning" | "error";

export interface DoctorCheck {
  name: string;
  status: CheckStatus;
  message: string;
  fix?: string;
}

export interface DoctorResult {
  ok: boolean;
  exitCode: 0 | 1;
  checks: DoctorCheck[];
  errors: number;
  warnings: number;
  root: string;
}

function canWriteDirectory(path: string): boolean {
  try {
    const probe = join(path, `.archpilot-doctor-${process.pid}.tmp`);
    writeFileSync(probe, "ok", "utf8");
    rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

export function runDoctor(options: DoctorOptions): DoctorResult {
  const logger = createLogger(options);
  const root = resolveRoot(options.cwd);
  const paths = archpilotPaths(root);
  const checks: DoctorCheck[] = [];

  const major = Number(process.versions.node.split(".")[0] ?? 0);
  checks.push({
    name: "node",
    status: major >= 20 ? "ok" : "error",
    message: `Node.js ${process.versions.node} detected (Node.js 20 or newer is required).`,
    ...(major < 20 ? { fix: "Install Node.js 20 or newer." } : {}),
  });

  checks.push({
    name: "version",
    status: "ok",
    message: `ArchPilot ${VERSION}.`,
  });

  const gitRoot = findRepositoryRoot(options.cwd);
  checks.push({
    name: "repository",
    status: gitRoot ? "ok" : "warning",
    message: gitRoot
      ? "Git repository detected. Paths are reported relative to the repository root."
      : "Not inside a Git repository. ArchPilot uses the current directory as the repository root.",
    ...(gitRoot ? {} : { fix: "Run `git init` if you want Git-based checks." }),
  });

  let config: ArchPilotConfig | null = null;
  try {
    config = loadConfig(root);
    checks.push({
      name: "configuration",
      status: "ok",
      message: "Configuration is valid.",
    });
  } catch (error) {
    checks.push({
      name: "configuration",
      status: "error",
      message: (error as Error).message.split("\n")[0] ?? "Configuration is invalid.",
      fix: "Fix .archpilot/config.json or run `archpilot init --force`.",
    });
  }

  const legacy = findLegacyDirectory(root);
  if (legacy) {
    checks.push({
      name: "legacy-directory",
      status: "warning",
      message: legacyMigrationMessage(),
      fix: "Review the old directory and rename it to .archpilot yourself. ArchPilot never moves user data automatically.",
    });
  }

  if (!existsSync(paths.dir)) {
    checks.push({
      name: "directories",
      status: "warning",
      message: "The .archpilot directory does not exist.",
      fix: "Run `archpilot init`.",
    });
  } else {
    checks.push({
      name: "directories",
      status: "ok",
      message: "The .archpilot directory exists.",
    });
  }

  if (!existsSync(paths.database)) {
    checks.push({
      name: "index",
      status: "warning",
      message: "No local index database exists.",
      fix: "Run `archpilot analyze`.",
    });
  } else {
    try {
      const index = openIndex(paths.database);
      const count = index.count();
      const backend = index.backend;
      index.close();
      checks.push({
        name: "index",
        status: "ok",
        message: `Local index is readable (${count} files, ${backend}).`,
      });
    } catch (error) {
      const firstLine = (error as Error).message.split(/\r?\n/)[0] ?? "unknown error";
      checks.push({
        name: "index",
        status: "error",
        message: `Local index is not readable: ${firstLine}`,
        fix:
          error instanceof IndexError && error.hint
            ? error.hint
            : "Run `archpilot analyze --full` to rebuild the index.",
      });
    }
  }

  if (existsSync(paths.dir)) {
    for (const [name, directory] of [
      ["index-permissions", paths.indexDir],
      ["report-permissions", paths.reportsDir],
      ["generated-permissions", paths.generatedDir],
    ] as const) {
      if (!existsSync(directory)) {
        checks.push({
          name,
          status: "warning",
          message: `${directory.slice(root.length + 1).replace(/\\/g, "/")} does not exist.`,
          fix: "Run `archpilot init`.",
        });
        continue;
      }
      const writable = canWriteDirectory(directory);
      checks.push({
        name,
        status: writable ? "ok" : "error",
        message: writable
          ? `${directory.slice(root.length + 1).replace(/\\/g, "/")} is writable.`
          : `${directory.slice(root.length + 1).replace(/\\/g, "/")} is not writable.`,
        ...(writable ? {} : { fix: "Check directory permissions and try again." }),
      });
    }
  }

  if (isGitAvailable()) {
    const git = getGitSummary(root);
    if (git.available) {
      checks.push({
        name: "git",
        status: "ok",
        message: `Git is available${git.branch ? ` on branch ${git.branch}` : ""} (${git.dirtyFiles.length} changed files).`,
      });
    } else {
      checks.push({
        name: "git",
        status: "warning",
        message: "Git is installed, but this directory is not a Git working tree.",
      });
    }
  } else {
    checks.push({
      name: "git",
      status: "warning",
      message: "Git is not available on PATH. Git-based checks are disabled.",
      fix: "Install Git and make sure it is on PATH.",
    });
  }

  if (config) {
    const status = getProviderStatus(config.provider);
    if (config.provider.name === "none") {
      checks.push({
        name: "provider",
        status: "ok",
        message: "Provider: none. All processing stays local and no API key is required.",
      });
    } else {
      const details = [
        status.model ? `model: ${redactText(status.model)}` : null,
        status.baseUrl ? `endpoint: ${redactText(status.baseUrl)}` : null,
      ].filter((entry): entry is string => entry !== null);
      checks.push({
        name: "provider",
        status: status.configured ? "ok" : "warning",
        message: `Provider: ${status.name}${details.length > 0 ? ` (${details.join(", ")})` : ""}. ${status.message}`,
        ...(status.configured
          ? {}
          : { fix: "Set ARCHPILOT_API_KEY or the provider-specific API key in your environment." }),
      });
    }
  } else {
    checks.push({
      name: "provider",
      status: "warning",
      message: "Provider status could not be checked because the configuration is invalid.",
    });
  }

  if (existsSync(paths.reportsDir) && existsSync(paths.generatedDir)) {
    const writable = canWriteDirectory(paths.reportsDir) && canWriteDirectory(paths.generatedDir);
    checks.push({
      name: "generated-files",
      status: writable ? "ok" : "error",
      message: writable
        ? "Generated reports and context directories are writable."
        : "Generated reports or context files are not writable.",
      ...(writable
        ? {}
        : { fix: "Check directory permissions for .archpilot/reports and .archpilot/generated." }),
    });
  } else if (existsSync(paths.dir)) {
    checks.push({
      name: "generated-files",
      status: "warning",
      message: "Generated reports directory is missing.",
      fix: "Run `archpilot init`.",
    });
  }

  const agentsPath = join(root, "AGENTS.md");
  if (existsSync(agentsPath)) {
    let writable: boolean;
    try {
      const fileStat = statSync(agentsPath);
      writable = (fileStat.mode & 0o200) !== 0 || canWriteDirectory(root);
    } catch {
      writable = false;
    }
    checks.push({
      name: "agents-file",
      status: writable ? "ok" : "warning",
      message: writable
        ? "AGENTS.md is present and writable. ArchPilot does not overwrite a user-owned file."
        : "AGENTS.md exists but may not be writable.",
    });
  }

  const errors = checks.filter((entry) => entry.status === "error").length;
  const warnings = checks.filter((entry) => entry.status === "warning").length;
  const exitCode: 0 | 1 = errors > 0 ? 1 : 0;
  const result: DoctorResult = {
    ok: errors === 0,
    exitCode,
    checks,
    errors,
    warnings,
    root,
  };

  if (options.json) {
    printJson(result);
    return result;
  }

  logger.info("ArchPilot doctor");
  logger.info("");
  for (const check of checks) {
    const line = `[${check.status}] ${check.name}: ${check.message}`;
    if (check.status === "error") logger.error(line);
    else if (check.status === "warning") logger.warn(line);
    else logger.info(line);
    if (check.fix) logger.info(`  Fix: ${check.fix}`);
  }
  logger.info("");
  logger.info(
    `Summary: ${checks.filter((entry) => entry.status === "ok").length} ok, ${warnings} warnings, ${errors} errors.`,
  );
  logger.info("No secrets were printed by this command.");
  return result;
}
