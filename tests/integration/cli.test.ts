import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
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
    env: { ...process.env, NO_COLOR: "1" },
  });
}

function runCliResult(args: string[], cwd: string) {
  return spawnSync(process.execPath, [tsxCli, cliEntry, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env, NO_COLOR: "1" },
  });
}

describe("CLI", () => {
  it("prints the version and help", () => {
    const version = runCli(["--version"], projectRoot);
    expect(version.trim()).toBe("0.2.0");

    const help = runCli(["--help"], projectRoot);
    expect(help).toContain("archpilot");
    expect(help).toContain("init");
    expect(help).toContain("analyze");
    expect(help).toContain("context");
    expect(help).toContain("plan");
    expect(help).toContain("verify");
    expect(help).toContain("doctor");
  });

  it("documents common options and exit codes for every command", () => {
    for (const command of [
      "init",
      "analyze",
      "context",
      "plan",
      "verify",
      "doctor",
      "readiness",
      "context-diff",
      "feedback",
    ]) {
      const help = runCli([command, "--help"], projectRoot);
      expect(help, command).toContain("--json");
      expect(help, command).toContain("--no-color");
      expect(help, command).toContain("--verbose");
      expect(help, command).toContain("Exit codes:");
      expect(help, command).toContain("3  unexpected internal error");
    }
    expect(runCli(["analyze", "--help"], projectRoot)).toContain("--write-agents");
    expect(runCli(["context", "--help"], projectRoot)).toContain("--include-low-confidence");
    expect(runCli(["context", "--help"], projectRoot)).toContain("--show-excluded");
    expect(runCli(["context", "--help"], projectRoot)).toContain("--explain");
    expect(runCli(["context", "--help"], projectRoot)).toContain("--no-feedback");
    expect(runCli(["verify", "--help"], projectRoot)).toContain("1  one or more error findings");
  }, 30_000);

  it("prints JSON only for configuration errors and uses exit code 2", () => {
    const root = createTempRepo();
    const result = runCliResult(["verify", "--json"], root);
    expect(result.status).toBe(2);
    const payload = JSON.parse(result.stdout) as {
      ok: boolean;
      error: { message: string; exitCode: number };
    };
    expect(payload.ok).toBe(false);
    expect(payload.error.exitCode).toBe(2);
    expect(result.stdout.trim().startsWith("{")).toBe(true);
    expect(result.stderr.trim()).toBe("");
  });

  it("returns exit code 1 for verification findings", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "exit-demo", scripts: { test: "vitest run" } }),
      "src/index.ts": "export const value = 1;\n",
    });
    runCli(["init", "--json"], root);
    runCli(["analyze", "--json"], root);
    rmSync(join(root, "package.json"));
    const result = runCliResult(["verify", "--json"], root);
    expect(result.status).toBe(1);
    const payload = JSON.parse(result.stdout) as { exitCode: number; errors: number };
    expect(payload.exitCode).toBe(1);
    expect(payload.errors).toBeGreaterThan(0);
  });

  it("works in an empty non-Git directory and honors --write-agents", () => {
    const root = createTempRepo();
    const init = JSON.parse(runCli(["init", "--json", "--no-color"], root)) as {
      ok: boolean;
    };
    expect(init.ok).toBe(true);
    const analyze = JSON.parse(runCli(["analyze", "--json", "--write-agents"], root)) as {
      agentsAction: string;
    };
    expect(analyze.agentsAction).toBe("created");
    expect(existsSync(join(root, "AGENTS.md"))).toBe(true);
    const doctor = JSON.parse(runCli(["doctor", "--json"], root)) as {
      checks: { name: string; status: string }[];
    };
    expect(doctor.checks.find((check) => check.name === "repository")?.status).toBe("warning");
  });

  it("writes no ANSI color codes with --no-color", () => {
    const root = createTempRepo();
    const output = runCli(["init", "--no-color"], root);
    expect(output).not.toContain("\u001b[");
  });

  it("runs context, readiness, diff, and feedback with structured output", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({
        name: "workflow-demo",
        scripts: { test: "vitest run" },
        dependencies: { express: "^4.19.0" },
        devDependencies: { vitest: "^2.0.0" },
      }),
      "src/services/auth-service.ts":
        "export async function startOAuthLogin(provider: string) { return { provider }; }\n",
      "src/routes/auth.ts":
        'import { startOAuthLogin } from "../services/auth-service";\nexport const authRoute = () => startOAuthLogin("github");\n',
      "tests/auth-service.test.ts":
        'import { startOAuthLogin } from "../src/services/auth-service";\nexport const testValue = startOAuthLogin;\n',
    });
    runCli(["init", "--json"], root);
    runCli(["analyze", "--json"], root);

    const context = JSON.parse(
      runCli(["context", "Add OAuth login", "--json", "--show-excluded"], root),
    ) as {
      interpretation: { action: string };
      likelyDomain: { id: string } | null;
      readFirstFiles: { path: string }[];
      budget: { maxFiles: number };
      outputPath: string;
    };
    expect(context.interpretation.action).toBe("add");
    expect(context.likelyDomain?.id).toBe("authentication");
    expect(context.readFirstFiles.map((file) => file.path)).toContain(
      "src/services/auth-service.ts",
    );
    expect(context.budget.maxFiles).toBe(12);
    expect(existsSync(join(root, context.outputPath))).toBe(true);

    const readiness = JSON.parse(runCli(["readiness", "Add OAuth login", "--json"], root)) as {
      score: number;
      likelyFiles: unknown[];
    };
    expect(readiness.score).toBeGreaterThan(0);
    expect(readiness.likelyFiles.length).toBeGreaterThan(0);

    const diff = JSON.parse(runCli(["context-diff", "Add OAuth login", "--json"], root)) as {
      added: string[];
      removed: string[];
    };
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);

    const feedback = JSON.parse(runCli(["feedback", "helpful", "--json"], root)) as {
      action: string;
    };
    expect(feedback.action).toBe("recorded");
    const exported = JSON.parse(runCli(["feedback", "export", "--json"], root)) as {
      action: string;
      events: number;
    };
    expect(exported.action).toBe("exported");
    expect(exported.events).toBe(1);
  }, 30_000);

  it("returns exit code 2 for context-diff without a snapshot", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "no-snapshot", scripts: { test: "vitest run" } }),
      "src/index.ts": "export const value = 1;\n",
    });
    runCli(["init", "--json"], root);
    runCli(["analyze", "--json"], root);
    const result = runCliResult(["context-diff", "Add OAuth login", "--json"], root);
    expect(result.status).toBe(2);
    const payload = JSON.parse(result.stdout) as { ok: boolean; error: { exitCode: number } };
    expect(payload.ok).toBe(false);
    expect(payload.error.exitCode).toBe(2);
  });

  it("accepts --json after and before subcommands", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "cli-demo", scripts: { test: "vitest run" } }),
      "src/index.ts": "export const value = 1;\n",
    });

    const initOutput = runCli(["init", "--json"], root);
    const init = JSON.parse(initOutput) as { ok: boolean; created: string[] };
    expect(init.ok).toBe(true);
    expect(init.created).toContain(".archpilot/config.json");

    const analyzeOutput = runCli(["--json", "analyze"], root);
    const analyze = JSON.parse(analyzeOutput) as { ok: boolean; counts: { indexed: number } };
    expect(analyze.ok).toBe(true);
    expect(analyze.counts.indexed).toBeGreaterThan(0);
    expect(existsSync(join(root, ".archpilot", "reports", "architecture.md"))).toBe(true);

    const verifyOutput = runCli(["verify", "--json"], root);
    const verify = JSON.parse(verifyOutput) as { exitCode: number; findings: unknown[] };
    expect(verify.exitCode).toBe(0);
    expect(Array.isArray(verify.findings)).toBe(true);
  });
});
