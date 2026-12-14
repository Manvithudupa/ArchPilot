import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runInit } from "../../src/commands/init.js";
import { runVerify } from "../../src/commands/verify.js";
import { archpilotPaths } from "../../src/config/config.js";
import { openIndex } from "../../src/indexer/openIndex.js";
import { loadSummary } from "../../src/indexer/summaryStore.js";
import {
  cleanupTempRepos,
  createTempRepo,
  readRepoFile,
  typescriptFixture,
} from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;

describe("Python repositories", () => {
  it("detects FastAPI and Pytest, tests, and commands", () => {
    const root = createTempRepo({
      "pyproject.toml": [
        "[project]",
        'name = "py-demo"',
        'dependencies = ["fastapi>=0.115", "pytest>=8"]',
        "",
        "[tool.pytest.ini_options]",
        'testpaths = ["tests"]',
      ].join("\n"),
      "app/main.py": [
        "from fastapi import FastAPI",
        "app = FastAPI()",
        "def create_invitation(email: str):",
        "    return {'email': email}",
      ].join("\n"),
      "tests/test_main.py": [
        "from app.main import create_invitation",
        "def test_invitation():",
        "    assert create_invitation('a@example.com')",
      ].join("\n"),
    });
    runInit({ cwd: root, ...options });
    const analysis = runAnalyze({ cwd: root, ...options });
    expect(analysis.detected.languages).toContain("Python");
    expect(analysis.detected.frameworks).toContain("FastAPI");
    expect(analysis.detected.testFrameworks).toContain("Pytest");

    const summary = loadSummary(root);
    expect(summary?.packageManager).toBeNull();
    expect(summary?.conventions.commands.test).toBe("pytest");
    expect(summary?.testFiles).toContain("tests/test_main.py");

    const index = openIndex(archpilotPaths(root).database);
    try {
      const main = index.getFile("app/main.py");
      expect(main?.language).toBe("python");
      expect(main?.testAssociation).toContain("tests/test_main.py");
    } finally {
      index.close();
    }

    const context = runContext({ cwd: root, task: "Add team invitations", ...options });
    expect(readRepoFile(root, context.outputPath as string)).toContain("app/main.py");
    expect(runVerify({ cwd: root, ...options }).exitCode).toBe(0);
  });
});

describe("unsupported and empty repositories", () => {
  it("does not crash on an unsupported-language repository", () => {
    const root = createTempRepo({
      "app.rb": "puts :hello\n",
      "lib/task.rb": "class Task; end\n",
      "README.md": "# Ruby project\n",
    });
    runInit({ cwd: root, ...options });
    const analysis = runAnalyze({ cwd: root, ...options });
    expect(analysis.ok).toBe(true);
    expect(analysis.counts.unsupported).toBe(2);
    expect(existsSync(archpilotPaths(root).architecture)).toBe(true);
    const architecture = readRepoFile(root, ".archpilot/reports/architecture.md");
    expect(architecture).toContain("No supported source languages were detected");
    expect(architecture).toContain("unsupported languages");

    const summary = loadSummary(root);
    expect(summary?.languages).toEqual([]);
    expect(summary?.unknowns.join(" ")).toContain("unsupported");
  });

  it("handles an empty repository without crashing", () => {
    const root = createTempRepo();
    runInit({ cwd: root, ...options });
    const analysis = runAnalyze({ cwd: root, ...options });
    expect(analysis.counts.indexed).toBe(0);
    expect(analysis.counts.source).toBe(0);
    expect(existsSync(archpilotPaths(root).architecture)).toBe(true);
    expect(existsSync(join(root, "AGENTS.md"))).toBe(false);
    expect(existsSync(join(root, ".archpilot", "generated", "AGENTS.md"))).toBe(true);
    expect(readRepoFile(root, ".archpilot/reports/architecture.md")).toContain(
      "The repository is empty or no files are indexed.",
    );
    expect(runVerify({ cwd: root, ...options }).exitCode).toBe(0);
  });

  it("honors include patterns but falls back for unusual layouts", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "flat", dependencies: { express: "4.0.0" } }),
      "server/main.ts": "export const server = 1;\n",
      "deep/other.ts": "export const other = 1;\n",
    });
    runInit({ cwd: root, ...options });
    const analysis = runAnalyze({ cwd: root, ...options });
    expect(analysis.counts.indexed).toBeGreaterThanOrEqual(3);
    expect(analysis.warnings.join(" ")).toContain("include patterns matched no source files");
    const summary = loadSummary(root);
    expect(summary?.languages).toContainEqual({ language: "TypeScript", count: 2 });
  });
});

describe("configuration and ignored content", () => {
  it("exits with code 2 on malformed configuration", () => {
    const root = createTempRepo({
      ".archpilot/config.json": "{ this is not json",
      "package.json": JSON.stringify({ name: "broken-config" }),
    });
    try {
      runAnalyze({ cwd: root, ...options });
      throw new Error("expected analyze to throw");
    } catch (error) {
      expect((error as { exitCode?: number }).exitCode).toBe(2);
    }

    try {
      runContext({ cwd: root, task: "Add a feature", ...options });
      throw new Error("expected context to throw");
    } catch (error) {
      expect((error as { exitCode?: number }).exitCode).toBe(2);
    }
  });

  it("fails clearly when the index database is missing", () => {
    const root = typescriptFixture({ existingAgents: true });
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    rmSync(archpilotPaths(root).database, { force: true });
    try {
      runContext({ cwd: root, task: "Add team invitations", ...options });
      throw new Error("expected context to throw");
    } catch (error) {
      expect((error as { exitCode?: number }).exitCode).toBe(2);
      expect((error as Error).message).toContain("index");
    }
  });

  it("redacts token-like values from generated output", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "redaction-demo" }),
      "src/aws.ts": [
        'export const awsKey = "AKIAIOSFODNN7EXAMPLE";',
        'export const githubToken = "ghp_abcdefghijklmnopqrstuvwxyz123456";',
        'export const password = "super-secret-value";',
        "export function readAwsKey(): string { return awsKey; }",
        "",
      ].join("\n"),
    });
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    const files = [
      ".archpilot/reports/architecture.md",
      ".archpilot/reports/conventions.md",
      ".archpilot/index/summary.json",
    ];
    for (const file of files) {
      const content = readRepoFile(root, file);
      expect(content).not.toContain("AKIAIOSFODNN7EXAMPLE");
      expect(content).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz123456");
      expect(content).not.toContain("super-secret-value");
    }
  });

  it("does not scan ignored dependencies or generated output", () => {
    const root = typescriptFixture({ existingAgents: true });
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    const index = openIndex(archpilotPaths(root).database);
    try {
      const paths = index.listFiles().map((file) => file.relPath);
      expect(paths).not.toContain(".env");
      expect(paths.every((path) => !path.includes("node_modules"))).toBe(true);
      expect(paths.every((path) => !path.startsWith("dist/"))).toBe(true);
      expect(paths.every((path) => !path.startsWith("coverage/"))).toBe(true);
      expect(paths.every((path) => !path.startsWith(".archpilot/"))).toBe(true);
    } finally {
      index.close();
    }
  });
});
