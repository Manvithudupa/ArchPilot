import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const projectRoot = process.cwd();
const tsxCli = join(projectRoot, "node_modules", "tsx", "dist", "cli.mjs");
const cliEntry = join(projectRoot, "src", "cli.ts");

function runCli(args: string[], cwd: string): string {
  return execFileSync(process.execPath, [tsxCli, cliEntry, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });
}

describe("CLI", () => {
  it("prints the version and help", () => {
    const version = runCli(["--version"], projectRoot);
    expect(version.trim()).toBe("0.1.0");

    const help = runCli(["--help"], projectRoot);
    expect(help).toContain("archpilot");
    expect(help).toContain("init");
    expect(help).toContain("analyze");
    expect(help).toContain("context");
    expect(help).toContain("plan");
    expect(help).toContain("verify");
    expect(help).toContain("doctor");
  });

  it("accepts --json after and before subcommands", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "cli-demo", scripts: { test: "vitest run" } }),
      "src/index.ts": "export const value = 1;\n",
    });

    const initOutput = runCli(["init", "--json"], root);
    const init = JSON.parse(initOutput) as { ok: boolean; created: string[] };
    expect(init.ok).toBe(true);
    expect(init.created).toContain(".archipilot/config.json");

    const analyzeOutput = runCli(["--json", "analyze"], root);
    const analyze = JSON.parse(analyzeOutput) as { ok: boolean; counts: { indexed: number } };
    expect(analyze.ok).toBe(true);
    expect(analyze.counts.indexed).toBeGreaterThan(0);
    expect(existsSync(join(root, ".archipilot", "reports", "architecture.md"))).toBe(true);

    const verifyOutput = runCli(["verify", "--json"], root);
    const verify = JSON.parse(verifyOutput) as { exitCode: number; findings: unknown[] };
    expect(verify.exitCode).toBe(0);
    expect(Array.isArray(verify.findings)).toBe(true);
  });
});
