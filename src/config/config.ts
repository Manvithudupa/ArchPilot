import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ConfigError } from "../errors.js";
import { toPosixPath } from "../utils/text.js";

export type ProviderName = "none" | "openai" | "anthropic" | "ollama";

export interface ProviderConfig {
  name: ProviderName;
  baseUrl?: string;
  model?: string;
  maxTokens?: number;
}

export interface OutputConfig {
  writeAgentsFile: boolean;
  maxContextFiles: number;
}

export interface ArchPilotConfig {
  version: 1;
  include: string[];
  ignore: string[];
  maxFileSizeKb: number;
  provider: ProviderConfig;
  output: OutputConfig;
}

export const DEFAULT_CONFIG: ArchPilotConfig = {
  version: 1,
  include: ["src/**", "app/**", "lib/**", "packages/**", "tests/**", "test/**"],
  ignore: [
    "node_modules/**",
    "dist/**",
    "build/**",
    "coverage/**",
    ".next/**",
    ".archipilot/**",
  ],
  maxFileSizeKb: 500,
  provider: { name: "none" },
  output: { writeAgentsFile: true, maxContextFiles: 20 },
};

export function createDefaultConfig(): ArchPilotConfig {
  return structuredClone(DEFAULT_CONFIG);
}

export function archpilotPaths(root: string) {
  const dir = join(root, ".archipilot");
  return {
    dir,
    config: join(dir, "config.json"),
    gitignore: join(dir, ".gitignore"),
    indexDir: join(dir, "index"),
    database: join(dir, "index", "archpilot.sqlite"),
    summary: join(dir, "index", "summary.json"),
    generatedDir: join(dir, "generated"),
    reportsDir: join(dir, "reports"),
    architecture: join(dir, "reports", "architecture.md"),
    conventions: join(dir, "reports", "conventions.md"),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

/**
 * Validate a parsed configuration object. Throws a ConfigError with all issues.
 */
export function validateConfig(input: unknown): ArchPilotConfig {
  const issues: string[] = [];
  if (!isRecord(input)) {
    throw new ConfigError("Configuration must be a JSON object.", {
      hint: "Run `archpilot init --force` to replace the configuration.",
    });
  }

  if (input.version !== 1) {
    issues.push("`version` must be 1.");
  }
  if (!stringArray(input.include) || input.include.length === 0) {
    issues.push("`include` must be a non-empty array of glob strings.");
  }
  if (!stringArray(input.ignore)) {
    issues.push("`ignore` must be an array of glob strings.");
  }
  if (
    typeof input.maxFileSizeKb !== "number" ||
    !Number.isFinite(input.maxFileSizeKb) ||
    input.maxFileSizeKb <= 0 ||
    input.maxFileSizeKb > 100_000
  ) {
    issues.push("`maxFileSizeKb` must be a positive number up to 100000.");
  }

  if (!isRecord(input.provider)) {
    issues.push("`provider` must be an object with a `name`.");
  } else {
    const allowed = ["none", "openai", "anthropic", "ollama"];
    if (typeof input.provider.name !== "string" || !allowed.includes(input.provider.name)) {
      issues.push(`\`provider.name\` must be one of: ${allowed.join(", ")}.`);
    }
    if (input.provider.baseUrl !== undefined && typeof input.provider.baseUrl !== "string") {
      issues.push("`provider.baseUrl` must be a string when set.");
    }
    if (input.provider.model !== undefined && typeof input.provider.model !== "string") {
      issues.push("`provider.model` must be a string when set.");
    }
    if (
      input.provider.maxTokens !== undefined &&
      (typeof input.provider.maxTokens !== "number" ||
        !Number.isInteger(input.provider.maxTokens) ||
        input.provider.maxTokens <= 0)
    ) {
      issues.push("`provider.maxTokens` must be a positive integer when set.");
    }
  }

  if (!isRecord(input.output)) {
    issues.push("`output` must be an object.");
  } else {
    if (typeof input.output.writeAgentsFile !== "boolean") {
      issues.push("`output.writeAgentsFile` must be a boolean.");
    }
    if (
      typeof input.output.maxContextFiles !== "number" ||
      !Number.isInteger(input.output.maxContextFiles) ||
      input.output.maxContextFiles <= 0 ||
      input.output.maxContextFiles > 200
    ) {
      issues.push("`output.maxContextFiles` must be an integer between 1 and 200.");
    }
  }

  if (issues.length > 0) {
    throw new ConfigError(`Invalid ArchPilot configuration:\n- ${issues.join("\n- ")}`, {
      hint: "Fix `.archipilot/config.json` or run `archpilot init --force` for defaults.",
    });
  }

  const providerInput = input.provider as Record<string, unknown>;
  const provider: ProviderConfig = {
    name: providerInput.name as ProviderName,
  };
  if (typeof providerInput.baseUrl === "string") provider.baseUrl = providerInput.baseUrl;
  if (typeof providerInput.model === "string") provider.model = providerInput.model;
  if (typeof providerInput.maxTokens === "number") provider.maxTokens = providerInput.maxTokens;

  const output = input.output as Record<string, unknown>;
  return {
    version: 1,
    include: [...(input.include as string[])],
    ignore: [...(input.ignore as string[])],
    maxFileSizeKb: input.maxFileSizeKb as number,
    provider,
    output: {
      writeAgentsFile: output.writeAgentsFile as boolean,
      maxContextFiles: output.maxContextFiles as number,
    },
  };
}

export function loadConfig(root: string): ArchPilotConfig {
  const paths = archpilotPaths(root);
  if (!existsSync(paths.config)) {
    throw new ConfigError(`No ArchPilot configuration found at ${toPosixPath(paths.config)}.`, {
      hint: "Run `archpilot init` in this repository first.",
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(paths.config, "utf8"));
  } catch (error) {
    throw new ConfigError(`Cannot read .archipilot/config.json: ${(error as Error).message}`, {
      hint: "Fix the JSON syntax or run `archpilot init --force`.",
    });
  }

  return validateConfig(parsed);
}

export function writeDefaultConfig(root: string): { path: string; created: boolean } {
  const paths = archpilotPaths(root);
  if (existsSync(paths.config)) {
    return { path: paths.config, created: false };
  }
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileSync(paths.config, `${JSON.stringify(createDefaultConfig(), null, 2)}\n`, "utf8");
  return { path: paths.config, created: true };
}

export function resolveRepositoryRoot(start: string): string {
  return resolve(start);
}
