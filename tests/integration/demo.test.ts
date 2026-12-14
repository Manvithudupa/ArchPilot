import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runDoctor } from "../../src/commands/doctor.js";
import { runInit } from "../../src/commands/init.js";
import { runPlan } from "../../src/commands/plan.js";
import { runVerify } from "../../src/commands/verify.js";
import { openIndex } from "../../src/indexer/openIndex.js";
import { archpilotPaths } from "../../src/config/config.js";
import { loadSummary } from "../../src/indexer/summaryStore.js";
import { cleanupTempRepos, createTempRepo, readRepoFile } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;
const demoSource = join(process.cwd(), "examples", "demo-repo");

function copyDemoRepo(): string {
  const parent = createTempRepo();
  const root = join(parent, "demo-repo");
  cpSync(demoSource, root, { recursive: true });
  return root;
}

function generatedFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...generatedFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

describe("demo repository", () => {
  it("selects relevant files for realistic tasks and rejects unrelated ones", () => {
    const root = copyDemoRepo();
    const userAgents = readRepoFile(root, "AGENTS.md");
    runInit({ cwd: root, ...options });
    const analyze = runAnalyze({ cwd: root, ...options });
    expect(analyze.ok).toBe(true);
    expect(analyze.detected.languages).toContain("TypeScript");
    expect(analyze.detected.frameworks).toEqual(
      expect.arrayContaining(["Express", "React", "Prisma"].slice(0, 1)),
    );
    expect(analyze.detected.testFrameworks).toContain("Vitest");
    expect(analyze.agentsAction).toBe("existing-file-copy");
    expect(readRepoFile(root, "AGENTS.md")).toBe(userAgents);
    expect(existsSync(join(root, ".archipilot"))).toBe(false);

    const cases = [
      {
        task: "Add OAuth login",
        expected: "src/services/auth-service.ts",
        related: "tests/auth-service.test.ts",
        risk: "Authentication and permissions",
      },
      {
        task: "Add team invitations",
        expected: "src/services/invitation-service.ts",
        related: "tests/invitation-service.test.ts",
        risk: "Email and notifications",
      },
      {
        task: "Refactor the payment service",
        expected: "src/services/payment-service.ts",
        related: "tests/payment-service.test.ts",
        risk: "Payments and billing",
      },
      {
        task: "Add input validation",
        expected: "src/middleware/validate-request.ts",
        related: "tests/validate-request.test.ts",
        risk: null,
      },
    ] as const;

    for (const testCase of cases) {
      const context = runContext({ cwd: root, task: testCase.task, ...options });
      const paths = context.relevantFiles.map((file) => file.path);
      expect(context.noStrongMatches, testCase.task).toBe(false);
      expect(paths.length, testCase.task).toBeGreaterThan(0);
      expect(paths.slice(0, 3), testCase.task).toContain(testCase.expected);
      expect(paths, testCase.task).not.toContain("src/services/reporting-service.ts");
      expect(paths, testCase.task).not.toContain("src/lib/csv-export.ts");
      expect(context.relevantFiles.every((file) => file.score > 0)).toBe(true);
      expect(context.relevantFiles.every((file) => file.reasons.length > 0)).toBe(true);
      expect(context.relatedTests, testCase.task).toContain(testCase.related);
      if (testCase.risk) {
        expect(context.riskAreas, testCase.task).toContain(testCase.risk);
      }
      if (testCase.task === "Add OAuth login") {
        expect(context.riskAreas, testCase.task).not.toContain("Payments and billing");
      }

      const markdown = readRepoFile(root, context.outputPath as string);
      expect(markdown).toContain("no repository data was sent to an AI provider");
      expect(markdown).toContain("- Confidence:");
      expect(markdown).toContain("- Score:");
      expect(markdown).toContain("- Relationship:");
      expect(markdown).toContain("- Evidence:");
      expect(markdown).toContain("Why it may be relevant:");
      expect(markdown).not.toContain("sk-demo-not-a-real-key");
      expect(markdown).not.toContain("demo-only-secret-do-not-use");
      expect(markdown).not.toContain("demo-password");
      expect(markdown).not.toContain("export async function inviteTeamMember");
      expect(markdown).not.toContain(".archipilot");
    }

    const plan = runPlan({ cwd: root, task: "Refactor the payment service", ...options });
    expect(plan.sourceFilesModified).toBe(false);
    expect(plan.likelyFiles.map((file) => file.path)).toContain("src/services/payment-service.ts");
    expect(plan.likelyFiles.map((file) => file.path)).not.toContain(
      "src/services/reporting-service.ts",
    );
    const planMarkdown = readRepoFile(root, plan.outputPath as string);
    expect(planMarkdown).toContain("confidence:");
    expect(planMarkdown).not.toContain("sk-demo-not-a-real-key");

    for (const file of generatedFiles(join(root, ".archpilot"))) {
      const content = readFileSync(file, "utf8");
      expect(content, file).not.toContain("sk-demo-not-a-real-key");
      expect(content, file).not.toContain("demo-only-secret-do-not-use");
      expect(content, file).not.toContain("demo-password");
    }

    const index = openIndex(archpilotPaths(root).database);
    try {
      const indexed = index.listFiles().map((file) => file.relPath);
      expect(indexed).not.toContain(".env");
      expect(indexed).not.toContain(".env.example");
      expect(indexed).not.toContain("node_modules/express/index.js");
      expect(indexed).toContain("src/services/payment-service.ts");
    } finally {
      index.close();
    }

    const summary = loadSummary(root);
    expect(summary?.existingAgentFiles).toContain("AGENTS.md");
    expect(summary?.unknowns.length).toBeGreaterThan(0);
    expect(runVerify({ cwd: root, ...options }).exitCode).toBe(0);
    expect(runDoctor({ cwd: root, ...options }).exitCode).toBe(0);
  });

  it("says so when a task has no strongly relevant files", () => {
    const root = copyDemoRepo();
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    const context = runContext({
      cwd: root,
      task: "Improve lunar habitat hydroponics",
      ...options,
    });
    expect(context.noStrongMatches).toBe(true);
    expect(context.relevantFiles).toEqual([]);
    expect(context.possibleFiles.every((file) => file.confidence === "low")).toBe(true);
    const markdown = readRepoFile(root, context.outputPath as string);
    expect(markdown).toContain("No strongly relevant files were found.");
    expect(markdown).toContain("Possible files for review");
  });
});
