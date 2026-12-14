import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runInit } from "../../src/commands/init.js";
import { runPlan } from "../../src/commands/plan.js";
import { ConfigError } from "../../src/errors.js";
import {
  cleanupTempRepos,
  createTempRepo,
  readRepoFile,
  typescriptFixture,
} from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;

function filesUnder(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...filesUnder(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

describe("product naming", () => {
  it("creates .archpilot and never creates the old directory", () => {
    const root = typescriptFixture({ existingAgents: true });
    const result = runInit({ cwd: root, ...options });
    expect(result.created).toContain(".archpilot/config.json");
    expect(existsSync(join(root, ".archpilot"))).toBe(true);
    expect(existsSync(join(root, ".archipilot"))).toBe(false);
    expect(JSON.stringify(result)).not.toContain(".archipilot");
  });

  it("uses .archpilot for all generated paths and output", () => {
    const root = typescriptFixture({ existingAgents: true });
    runInit({ cwd: root, ...options });
    const analyze = runAnalyze({ cwd: root, ...options });
    const context = runContext({ cwd: root, task: "Add team invitations", ...options });
    const plan = runPlan({ cwd: root, task: "Refactor the payment service", ...options });

    expect(analyze.generated.every((path) => !path.includes(".archipilot"))).toBe(true);
    expect(context.outputPath).toMatch(/^\.archpilot\//);
    expect(plan.outputPath).toMatch(/^\.archpilot\//);
    expect(existsSync(join(root, ".archpilot", "reports", "architecture.md"))).toBe(true);
    expect(existsSync(join(root, ".archpilot", "generated", "AGENTS.md"))).toBe(true);
    expect(existsSync(join(root, ".archipilot"))).toBe(false);

    for (const path of filesUnder(join(root, ".archpilot"))) {
      expect(readFileSync(path, "utf8").toLowerCase()).not.toContain(".archipilot");
    }
  });

  it("reports an old directory without deleting or renaming it", () => {
    const root = createTempRepo({
      ".archipilot/config.json": JSON.stringify({ version: 1 }),
      ".archipilot/keep.txt": "user data",
      "package.json": JSON.stringify({ name: "legacy-demo" }),
    });
    const result = runInit({ cwd: root, ...options });
    expect(result.migration?.legacyDirectory).toBe(".archipilot");
    expect(result.migration?.message).toContain("does not delete or rename");
    expect(readRepoFile(root, ".archipilot/keep.txt")).toBe("user data");
    expect(existsSync(join(root, ".archipilot"))).toBe(true);
    expect(existsSync(join(root, ".archpilot"))).toBe(true);
    expect(JSON.stringify(result)).toContain(".archipilot");
  });

  it("explains migration when only the old configuration exists", () => {
    const root = createTempRepo({
      ".archipilot/config.json": "{}",
      "package.json": JSON.stringify({ name: "legacy-demo" }),
    });
    try {
      runAnalyze({ cwd: root, ...options });
      throw new Error("expected analyze to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).hint).toContain("old");
      expect((error as ConfigError).hint).toContain("rename it to .archpilot");
    }
  });

  it("keeps the repository free of the old spelling", () => {
    const result = spawnSync(process.execPath, ["scripts/check-names.mjs"], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(result.status, result.stderr).toBe(0);
  });
});
