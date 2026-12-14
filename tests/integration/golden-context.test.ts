import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runInit } from "../../src/commands/init.js";
import { cleanupTempRepos, createTempRepo, readRepoFile } from "../helpers/repo.js";

interface TaskDefinition {
  id: string;
  task: string;
  fixture: string;
  expected: string;
}

interface ExpectedContract {
  expectedAction: string;
  expectedDomain: string | null;
  expectedReadFirst: string[];
  acceptableAdditional: string[];
  forbiddenStrong: string[];
  expectedTests: string[];
  expectedRisks: string[];
  confidenceRange: string[];
  maxFiles: number;
}

const options = { json: true, color: false } as const;
const demoSource = join(process.cwd(), "examples", "demo-repo");
const tasks = JSON.parse(
  readFileSync(join(process.cwd(), "evals", "tasks.json"), "utf8"),
) as TaskDefinition[];
let root = "";

beforeAll(() => {
  root = join(createTempRepo(), "demo");
  cpSync(demoSource, root, { recursive: true });
  runInit({ cwd: root, ...options });
  runAnalyze({ cwd: root, ...options });
});

afterAll(cleanupTempRepos);

describe("golden context contracts", () => {
  for (const definition of tasks) {
    it(`keeps the contract for ${definition.id}`, () => {
      const expected = JSON.parse(
        readFileSync(join(process.cwd(), definition.expected), "utf8"),
      ) as ExpectedContract;
      const context = runContext({
        cwd: root,
        task: definition.task,
        maxFiles: String(expected.maxFiles),
        ...options,
      });
      const readFirst = context.readFirstFiles.map((file) => file.path);
      const high = context.readFirstFiles.filter((file) => file.confidence === "high");

      for (const path of expected.expectedReadFirst) {
        expect(readFirst, definition.id).toContain(path);
      }
      for (const path of expected.forbiddenStrong) {
        expect(
          high.map((file) => file.path),
          definition.id,
        ).not.toContain(path);
      }
      expect(context.interpretation.action, definition.id).toBe(expected.expectedAction);
      if (expected.expectedDomain === null) {
        expect(context.likelyDomain, definition.id).toBeNull();
      } else {
        expect(context.likelyDomain?.id, definition.id).toBe(expected.expectedDomain);
      }
      for (const testPath of expected.expectedTests) {
        expect(context.relatedTests, definition.id).toContain(testPath);
      }
      for (const risk of expected.expectedRisks) {
        expect(context.riskAreas, definition.id).toContain(risk);
      }
      for (const file of context.readFirstFiles) {
        expect(expected.confidenceRange, `${definition.id}:${file.path}`).toContain(
          file.confidence,
        );
      }
      expect(context.readFirstFiles.length, definition.id).toBeLessThanOrEqual(expected.maxFiles);
      expect(context.budget.maxFiles, definition.id).toBe(expected.maxFiles);
      expect(context.reviewFiles.every((file) => file.confidence === "low")).toBe(true);

      const markdown = readRepoFile(root, context.outputPath as string);
      expect(markdown).toContain("## Task interpretation");
      expect(markdown).toContain("## Read first");
      expect(markdown).toContain("## Review if relevant");
      expect(markdown).toContain("## Probably unrelated");
      expect(markdown).toContain("## Copy-paste prompt for an AI coding agent");
      expect(markdown).toContain("Tests to update or add:");
      expect(markdown).toContain("Verification commands:");
      expect(markdown).toContain("Stop and ask for clarification when:");
      expect(markdown).not.toContain("export async function startOAuthLogin");
      if (expected.expectedTests.length > 0) {
        expect(markdown).toContain(expected.expectedTests[0] as string);
      }
    });
  }

  it("honors max-files, show-excluded, and explain", () => {
    const context = runContext({
      cwd: root,
      task: "Add OAuth login",
      maxFiles: "1",
      showExcluded: true,
      explain: true,
      ...options,
    });
    expect(context.budget.maxFiles).toBe(1);
    expect(context.readFirstFiles.length).toBeLessThanOrEqual(1);
    const markdown = readRepoFile(root, context.outputPath as string);
    expect(markdown).toContain("Excluded examples");
    expect(markdown).toContain("Why included");
    expect(markdown).toContain("Context budget");
  });

  it("keeps the top three stable across repeated runs", () => {
    const first = runContext({ cwd: root, task: "Add OAuth login", ...options });
    const second = runContext({ cwd: root, task: "Add OAuth login", ...options });
    expect(second.readFirstFiles.map((file) => file.path)).toEqual(
      first.readFirstFiles.map((file) => file.path),
    );
  });
});
