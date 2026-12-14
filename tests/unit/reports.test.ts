import { describe, expect, it } from "vitest";
import { buildAgentsMarkdown } from "../../src/reports/agents.js";
import { buildArchitectureReport } from "../../src/reports/architecture.js";
import { buildConventionsReport } from "../../src/reports/conventions.js";
import type { FileRecord, ProjectSummary } from "../../src/types.js";
import { makeFileRecord } from "../helpers/repo.js";

const summary: ProjectSummary = {
  schemaVersion: 1,
  generatedAt: "2026-01-02T03:04:05.000Z",
  archpilotVersion: "0.1.0",
  repositoryName: "demo",
  languages: [{ language: "TypeScript", count: 4 }],
  frameworks: ["Next.js", "Prisma"],
  packageManager: "npm",
  testFrameworks: ["Vitest"],
  scripts: { test: "vitest run", typecheck: "tsc --noEmit" },
  dependencies: [{ name: "next", version: "15.0.0", dev: false, ecosystem: "node" }],
  manifests: ["package.json", "tsconfig.json"],
  fileCounts: {
    indexed: 6,
    source: 4,
    tests: 1,
    unsupported: 0,
    ignored: 3,
    tooLarge: 0,
    sensitive: 1,
    parseErrors: 0,
  },
  topDirectories: [
    { name: "src", fileCount: 4, languages: ["TypeScript"], roles: ["route", "service", "source"] },
    { name: "tests", fileCount: 1, languages: ["TypeScript"], roles: ["test"] },
  ],
  layers: [
    {
      name: "Services / domain logic",
      description: "Business logic and service modules",
      paths: ["src/services/invitation-service.ts"],
    },
  ],
  entryPoints: ["src/index.ts"],
  routeFiles: ["src/app/api/teams/route.ts"],
  serviceFiles: ["src/services/invitation-service.ts"],
  modelFiles: ["prisma/schema.prisma"],
  componentFiles: ["src/components/InviteForm.tsx"],
  testFiles: ["tests/invitation-service.test.ts"],
  highRiskPaths: ["prisma/schema.prisma", "src/services/invitation-service.ts"],
  riskAreas: [
    {
      label: "Email and notifications",
      paths: ["src/services/invitation-service.ts"],
    },
  ],
  existingAgentFiles: ["AGENTS.md"],
  conventions: {
    namingStyle: "kebab-case",
    namingEvidence: ["src/services/invitation-service.ts"],
    rules: [
      {
        text: "Source files use kebab-case names.",
        evidence: ["src/services/invitation-service.ts"],
      },
      { text: "Tests use Vitest.", evidence: ["package.json"] },
      { text: "TypeScript strict mode is enabled.", evidence: ["tsconfig.json"] },
    ],
    suggested: [{ text: "Add a lint command.", evidence: ["No lint command was detected."] }],
    unknowns: ["Database access conventions were not detected."],
    commands: {
      test: "npm run test",
      lint: null,
      typecheck: "npx tsc --noEmit",
      format: null,
      build: null,
      dev: null,
    },
    validationLibraries: ["zod"],
    apiResponsePatterns: ["Structured JSON responses"],
    databasePatterns: ["Prisma"],
  },
  unknowns: ["Architecture is inferred from paths."],
  git: { available: true, branch: "main", recentFiles: [], dirtyFiles: [] },
  ignoredDirectories: ["node_modules", "dist"],
};

const files: FileRecord[] = [
  makeFileRecord({
    relPath: "src/services/invitation-service.ts",
    role: "service",
    exports: ["inviteTeamMember"],
    imports: ["../lib/email", "next/server"],
  }),
  makeFileRecord({
    relPath: "src/app/api/teams/route.ts",
    role: "route",
    exports: ["POST"],
    imports: ["next/server"],
  }),
];

describe("Markdown reports", () => {
  it("builds a stable architecture report with required sections", () => {
    const first = buildArchitectureReport(summary, files);
    const second = buildArchitectureReport(summary, files);
    expect(first).toBe(second);
    expect(first).toContain("# Repository Architecture");
    expect(first).toContain("## Detected");
    expect(first).toContain("## Suggested");
    expect(first).toContain("## Unknown");
    expect(first).toContain("## Needs human review");
    expect(first).toContain("## Languages");
    expect(first).toContain("### Frameworks and tools");
    expect(first).toContain("## Package manager and scripts");
    expect(first).toContain("## Top-level directories");
    expect(first).toContain("## Important entry points");
    expect(first).toContain("### Detected code areas");
    expect(first).toContain("## Dependency and import observations");
    expect(first).toContain("### High-risk directories and files");
    expect(first).toContain("confidence:");
    expect(first).toContain("## Likely architectural layers (suggested)");
    expect(first).toContain("ArchPilot 0.1.0");
    expect(first).toContain("2026-01-02");
  });

  it("separates detected rules, suggested rules, and unknowns", () => {
    const report = buildConventionsReport(summary);
    expect(report).toContain("# Repository Conventions");
    expect(report).toContain("## Detected");
    expect(report).toContain("## Detected rules");
    expect(report).toContain("## Suggested rules");
    expect(report).toContain("## Unknowns");
    expect(report).toContain("kebab-case");
    expect(report).toContain("npm run test");
    expect(report).toContain("AGENTS.md");
    expect(report).toContain("evidence:");
    expect(report).toContain("confidence:");
    expect(report).toContain("## Needs human review");
    expect(report).toContain("No lint command was detected");
  });

  it("builds an AGENTS.md with rules, commands, and risk areas", () => {
    const report = buildAgentsMarkdown(summary);
    expect(report).toContain("# AGENTS.md");
    expect(report).toContain("## Commands");
    expect(report).toContain("## Repository rules");
    expect(report).toContain("kebab-case");
    expect(report).toContain("## High-risk areas");
    expect(report).toContain("archpilot verify");
    expect(report).toContain("Repository evidence wins");
  });
});
