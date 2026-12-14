import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runDoctor } from "../../src/commands/doctor.js";
import { runInit } from "../../src/commands/init.js";
import { runPlan } from "../../src/commands/plan.js";
import { runVerify } from "../../src/commands/verify.js";
import { archpilotPaths } from "../../src/config/config.js";
import { openIndex } from "../../src/indexer/openIndex.js";
import { loadSummary } from "../../src/indexer/summaryStore.js";
import { sha256 } from "../../src/utils/text.js";
import { cleanupTempRepos, readRepoFile, typescriptFixture } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;

describe("full TypeScript workflow", () => {
  it("runs init, analyze, context, plan, verify, and doctor", () => {
    const root = typescriptFixture({ existingAgents: true });
    const userAgents = readRepoFile(root, "AGENTS.md");
    const paths = archpilotPaths(root);
    const sourceBefore = sha256(readRepoFile(root, "src/services/invitation-service.ts"));

    const init = runInit({ cwd: root, ...options });
    expect(init.created).toContain(".archpilot/config.json");
    expect(existsSync(paths.config)).toBe(true);
    expect(existsSync(paths.indexDir)).toBe(true);
    expect(existsSync(paths.generatedDir)).toBe(true);
    expect(existsSync(paths.reportsDir)).toBe(true);
    expect(existsSync(paths.gitignore)).toBe(true);

    const config = JSON.parse(readRepoFile(root, ".archpilot/config.json")) as {
      version: number;
      provider: { name: string };
    };
    expect(config.version).toBe(1);
    expect(config.provider.name).toBe("none");

    const analysis = runAnalyze({ cwd: root, ...options });
    expect(analysis.ok).toBe(true);
    expect(analysis.detected.languages).toContain("TypeScript");
    expect(analysis.detected.frameworks).toEqual(expect.arrayContaining(["Next.js", "Prisma"]));
    expect(analysis.detected.testFrameworks).toContain("Vitest");
    expect(analysis.counts.tests).toBe(1);
    expect(analysis.counts.routes).toBe(1);
    expect(analysis.agentsAction).toBe("existing-file-copy");

    expect(existsSync(paths.architecture)).toBe(true);
    expect(existsSync(paths.conventions)).toBe(true);
    expect(existsSync(join(paths.generatedDir, "AGENTS.md"))).toBe(true);
    expect(readRepoFile(root, "AGENTS.md")).toBe(userAgents);

    const architecture = readRepoFile(root, ".archpilot/reports/architecture.md");
    const conventions = readRepoFile(root, ".archpilot/reports/conventions.md");
    const agentsCopy = readRepoFile(root, ".archpilot/generated/AGENTS.md");
    expect(architecture).toContain("## Languages");
    expect(architecture).toContain("## Important entry points");
    expect(conventions).toContain("## Detected rules");
    expect(agentsCopy).toContain("Repository rules for AI coding agents");
    expect(architecture).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");
    expect(conventions).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");
    expect(agentsCopy).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");

    const index = openIndex(paths.database);
    try {
      const indexedPaths = index.listFiles().map((file) => file.relPath);
      expect(indexedPaths).toContain("src/services/invitation-service.ts");
      expect(indexedPaths).toContain("tests/invitation-service.test.ts");
      expect(indexedPaths.some((path) => path.startsWith("node_modules/"))).toBe(false);
      expect(indexedPaths.some((path) => path.startsWith("dist/"))).toBe(false);
      expect(indexedPaths.some((path) => path.startsWith("coverage/"))).toBe(false);
      expect(indexedPaths).not.toContain(".env");
      expect(index.getFile("src/app/api/teams/route.ts")?.role).toBe("route");
      expect(index.getFile("src/services/invitation-service.ts")?.testAssociation).toContain(
        "tests/invitation-service.test.ts",
      );
    } finally {
      index.close();
    }

    const summary = loadSummary(root);
    expect(summary).not.toBeNull();
    expect(summary?.conventions.rules.length).toBeGreaterThan(0);
    expect(summary?.riskAreas.length).toBeGreaterThan(0);

    const context = runContext({ cwd: root, task: "Add team invitations", ...options });
    expect(context.outputPath).toBe(".archpilot/generated/context-add-team-invitations.md");
    expect(context.relevantFiles.length).toBeGreaterThan(0);
    expect(context.relevantFiles[0]?.path).toBe("src/services/invitation-service.ts");
    expect(context.relevantFiles.every((file) => file.reasons.length > 0)).toBe(true);
    expect(context.relevantFiles.every((file) => file.score > 0)).toBe(true);
    expect(context.relevantFiles.every((file) => file.confidence !== undefined)).toBe(true);
    expect(context.noStrongMatches).toBe(false);
    expect(context.relevantFiles.some((file) => file.path === "package.json")).toBe(false);
    expect(context.relatedTests).toContain("tests/invitation-service.test.ts");
    const contextMarkdown = readRepoFile(root, context.outputPath as string);
    for (const heading of [
      "## Task",
      "## Task interpretation",
      "## Repository snapshot",
      "## Read first",
      "## Review if relevant",
      "## Probably unrelated",
      "## Relevant exported symbols",
      "## Existing patterns to reuse",
      "## Repository rules",
      "## Related tests",
      "## Risks and constraints",
      "## Files that should not be changed without review",
      "## Suggested implementation sequence",
      "## Suggested verification commands",
      "## Copy-paste prompt for an AI coding agent",
    ]) {
      expect(contextMarkdown).toContain(heading);
    }
    expect(contextMarkdown).toContain("inviteTeamMember");
    expect(contextMarkdown).toContain("- Score:");
    expect(contextMarkdown).toContain("- Relationship: direct");
    expect(contextMarkdown).toContain("- Evidence:");
    expect(contextMarkdown).toContain("Why it may be relevant:");
    expect(contextMarkdown).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");
    expect(contextMarkdown).not.toContain("do-not-copy-this-value");

    const plan = runPlan({ cwd: root, task: "Refactor the payment service", ...options });
    expect(plan.sourceFilesModified).toBe(false);
    expect(plan.outputPath).toBe(".archpilot/generated/plan-refactor-the-payment-service.md");
    const planMarkdown = readRepoFile(root, plan.outputPath as string);
    expect(planMarkdown).toContain("## Task interpretation");
    expect(planMarkdown).toContain("## Likely affected files (estimates)");
    expect(planMarkdown).toContain("## Related files that may need review");
    expect(planMarkdown).toContain("## Related tests");
    expect(planMarkdown).toContain("## Configuration, schema, and migration files");
    expect(planMarkdown).toContain("## Detected architectural boundaries");
    expect(planMarkdown).toContain("## Potential duplicate utilities");
    expect(planMarkdown).toContain("## Potential high-risk areas");
    expect(planMarkdown).toContain("## Suggested implementation sequence");
    expect(planMarkdown).toContain("## Suggested verification steps");
    expect(planMarkdown).toContain("did not run the code or modify source files");
    expect(planMarkdown).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");

    expect(sha256(readRepoFile(root, "src/services/invitation-service.ts"))).toBe(sourceBefore);
    expect(readRepoFile(root, "AGENTS.md")).toBe(userAgents);

    const verify = runVerify({ cwd: root, ...options });
    expect(verify.exitCode).toBe(0);
    expect(verify.errors).toBe(0);

    const doctor = runDoctor({ cwd: root, ...options });
    expect(doctor.exitCode).toBe(0);
    expect(doctor.checks.find((check) => check.name === "configuration")?.status).toBe("ok");
    expect(doctor.checks.find((check) => check.name === "index")?.status).toBe("ok");
    expect(doctor.checks.find((check) => check.name === "provider")?.message).toContain("local");
    expect(JSON.stringify(doctor)).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");

    const second = runAnalyze({ cwd: root, ...options });
    expect(second.counts.reused).toBe(second.counts.indexed);
    expect(readRepoFile(root, "AGENTS.md")).toBe(userAgents);
  });

  it("writes only the generated AGENTS.md by default", () => {
    const root = typescriptFixture({ existingAgents: false });
    runInit({ cwd: root, ...options });
    const first = runAnalyze({ cwd: root, ...options });
    expect(first.agentsAction).toBe("generated-copy");
    expect(existsSync(join(root, "AGENTS.md"))).toBe(false);
    expect(readRepoFile(root, ".archpilot/generated/AGENTS.md")).toContain(
      "generated by ArchPilot",
    );

    const second = runAnalyze({ cwd: root, writeAgents: true, ...options });
    expect(second.agentsAction).toBe("created");
    expect(readRepoFile(root, "AGENTS.md")).toContain("# AGENTS.md");
    expect(readRepoFile(root, "AGENTS.md")).toContain("generated by ArchPilot");

    const third = runAnalyze({ cwd: root, ...options });
    expect(third.agentsAction).toBe("existing-file-copy");
    expect(readRepoFile(root, "AGENTS.md")).toContain("# AGENTS.md");
  });

  it("keeps user AGENTS.md safe and reports a generated copy", () => {
    const root = typescriptFixture({ existingAgents: true });
    runInit({ cwd: root, ...options });
    const before = readRepoFile(root, "AGENTS.md");
    const result = runAnalyze({ cwd: root, ...options });
    expect(result.agentsAction).toBe("existing-file-copy");
    expect(result.warnings.join(" ")).toContain("AGENTS.md already exists");
    expect(readRepoFile(root, "AGENTS.md")).toBe(before);
    expect(readRepoFile(root, ".archpilot/generated/AGENTS.md")).toContain(
      "generated by ArchPilot",
    );
  });

  it("returns exit code 1 when a required manifest disappears", () => {
    const root = typescriptFixture();
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    rmSync(join(root, "package.json"));
    const verify = runVerify({ cwd: root, ...options });
    expect(verify.exitCode).toBe(1);
    expect(verify.findings.some((finding) => finding.check === "required-manifest")).toBe(true);
  });
});
