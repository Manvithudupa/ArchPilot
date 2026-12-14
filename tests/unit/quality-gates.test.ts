import { describe, expect, it } from "vitest";
import { buildImportGraph } from "../../src/ranking/imports.js";
import { detectDomainClusters, selectLikelyDomain } from "../../src/ranking/domains.js";
import { rankFiles } from "../../src/ranking/rank.js";
import { selectRelevantFiles, whyUnrelated } from "../../src/ranking/select.js";
import { tokenizeTask } from "../../src/ranking/tokenize.js";
import { interpretTask } from "../../src/task/interpret.js";
import { makeFileRecord } from "../helpers/repo.js";

const files = [
  makeFileRecord({
    relPath: "src/services/auth-service.ts",
    role: "service",
    exports: ["startOAuthLogin"],
    symbols: ["startOAuthLogin"],
    excerpt: "export async function startOAuthLogin(provider: string) {}",
    testAssociation: ["tests/auth-service.test.ts"],
  }),
  makeFileRecord({
    relPath: "src/services/notification-service.ts",
    role: "service",
    exports: ["sendNotification"],
    symbols: ["sendNotification"],
    excerpt: "export function sendNotification() {}",
  }),
  makeFileRecord({
    relPath: "src/lib/math.ts",
    role: "source",
    exports: ["add"],
    symbols: ["add"],
    excerpt: "export function add(a: number, b: number) { return a + b; }",
  }),
  makeFileRecord({
    relPath: "tests/auth-service.test.ts",
    role: "test",
    isTest: true,
    symbols: ["startOAuthLogin"],
  }),
];

function rank(task: string) {
  const interpretation = interpretTask(task);
  const clusters = detectDomainClusters(files);
  const domain = selectLikelyDomain(interpretation, clusters);
  return rankFiles(files, tokenizeTask(task), {
    interpretation,
    domain,
    domainClusters: clusters,
    importGraph: buildImportGraph(files),
  });
}

describe("product quality gates", () => {
  it("never gives a high-confidence match for generic role words", () => {
    const ranked = rank("Refactor the service");
    expect(ranked.filter((entry) => entry.confidence === "high")).toEqual([]);
    const selection = selectRelevantFiles(ranked, { maxFiles: 12, minScore: 3 });
    expect(selection.readFirst).toEqual([]);
    expect(selection.noStrongMatches).toBe(true);
  });

  it("selects only files with task-specific evidence", () => {
    const ranked = rank("Add OAuth login");
    const high = ranked.filter((entry) => entry.confidence === "high");
    expect(high.map((entry) => entry.file.relPath)).toContain("src/services/auth-service.ts");
    expect(high.map((entry) => entry.file.relPath)).not.toContain(
      "src/services/notification-service.ts",
    );
    for (const entry of high) {
      expect(entry.evidence.length).toBeGreaterThan(0);
      expect(entry.specificEvidence).toBe(true);
    }
  });

  it("keeps the context inside the file budget", () => {
    const selection = selectRelevantFiles(rank("Add OAuth login"), {
      maxFiles: 1,
      minScore: 3,
    });
    expect(selection.readFirst).toHaveLength(1);
    expect(selection.readFirst.length + selection.review.length).toBeLessThanOrEqual(1);
  });

  it("keeps the top three stable across repeated runs", () => {
    const first = selectRelevantFiles(rank("Add OAuth login"), { maxFiles: 12, minScore: 3 });
    const second = selectRelevantFiles(rank("Add OAuth login"), { maxFiles: 12, minScore: 3 });
    expect(second.readFirst.map((entry) => entry.file.relPath)).toEqual(
      first.readFirst.map((entry) => entry.file.relPath),
    );
  });

  it("explains why a generic-only file was not selected", () => {
    const ranked = rank("Refactor the service");
    const generic = ranked.find(
      (entry) => entry.file.relPath === "src/services/notification-service.ts",
    );
    expect(generic).toBeDefined();
    expect(whyUnrelated(generic!, 3)).toMatch(/generic|no task-specific/);
  });
});
