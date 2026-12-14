import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { archpilotPaths, createDefaultConfig, writeDefaultConfig } from "../config/config.js";
import { createLogger, printJson } from "../output/logger.js";
import { resolveRoot } from "./shared.js";
import { toPosixPath } from "../utils/text.js";

export interface InitOptions {
  cwd: string;
  force?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface InitResult {
  ok: true;
  root: string;
  created: string[];
  skipped: string[];
  configPath: string;
  nextCommand: string;
}

const STARTER_GITIGNORE = `# Local ArchPilot index and generated output.
# The repository is the source of truth; these files can be rebuilt.
index/
generated/
reports/
`;

export function runInit(options: InitOptions): InitResult {
  const logger = createLogger(options);
  const root = resolveRoot(options.cwd);
  const paths = archpilotPaths(root);
  const created: string[] = [];
  const skipped: string[] = [];

  mkdirSync(paths.dir, { recursive: true });

  if (existsSync(paths.config)) {
    if (options.force) {
      writeFileSync(paths.config, `${JSON.stringify(createDefaultConfig(), null, 2)}\n`, "utf8");
      created.push(".archipilot/config.json");
    } else {
      skipped.push(".archipilot/config.json");
    }
  } else {
    writeDefaultConfig(root);
    created.push(".archipilot/config.json");
  }

  for (const [relative, absolute] of [
    [".archipilot/index/", paths.indexDir],
    [".archipilot/generated/", paths.generatedDir],
    [".archipilot/reports/", paths.reportsDir],
  ] as const) {
    const existed = existsSync(absolute);
    mkdirSync(absolute, { recursive: true });
    if (!existed) created.push(relative);
  }

  if (existsSync(paths.gitignore)) {
    skipped.push(".archipilot/.gitignore");
  } else {
    writeFileSync(paths.gitignore, STARTER_GITIGNORE, "utf8");
    created.push(".archipilot/.gitignore");
  }

  // Never delete a user-owned configuration file. --force replaces only config.json.
  try {
    if (!existsSync(paths.config)) {
      writeDefaultConfig(root);
      created.push(".archipilot/config.json");
    }
  } catch {
    // The earlier read/write already reports the useful error.
  }

  const result: InitResult = {
    ok: true,
    root,
    created,
    skipped,
    configPath: ".archipilot/config.json",
    nextCommand: "archpilot analyze",
  };

  if (options.json) {
    printJson(result);
    return result;
  }

  logger.success("ArchPilot initialized in this repository.");
  for (const entry of created) {
    logger.info(`Created ${entry}`);
  }
  for (const entry of skipped) {
    logger.warn(`Kept existing ${entry} (use --force to replace the configuration).`);
  }
  if (skipped.includes(".archipilot/config.json") && !options.force) {
    logger.info("Existing configuration was preserved.");
  }
  logger.info("Run `archpilot analyze` to scan the project.");
  logger.debug(`Repository root: ${toPosixPath(root)}`);
  if (existsSync(paths.config)) {
    try {
      const config = JSON.parse(readFileSync(paths.config, "utf8")) as { provider?: { name?: string } };
      logger.debug(`Provider: ${config.provider?.name ?? "none"} (local only by default).`);
    } catch {
      // Broken config is reported by analyze with an actionable message.
    }
  }
  return result;
}
