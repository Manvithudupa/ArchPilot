import { describe, expect, it } from "vitest";
import { findRelatedTests, rankFiles } from "../../src/ranking/rank.js";
import { selectRelevantFiles } from "../../src/ranking/select.js";
import { tokenizeTask } from "../../src/ranking/tokenize.js";
import { makeFileRecord } from "../helpers/repo.js";

const invitationService = makeFileRecord({
  relPath: "src/services/invitation-service.ts",
  role: "service",
  exports: ["inviteTeamMember"],
  symbols: ["inviteTeamMember", "sendInvitationEmail"],
  imports: ["../lib/email"],
  excerpt: "team invitations and email delivery",
  testAssociation: ["tests/invitation-service.test.ts"],
});
const invitationTest = makeFileRecord({
  relPath: "tests/invitation-service.test.ts",
  role: "test",
  isTest: true,
  symbols: ["inviteTeamMember"],
});
const emailHelper = makeFileRecord({
  relPath: "src/lib/email.ts",
  role: "source",
  exports: ["sendEmail"],
  excerpt: "email delivery helper",
});
const routeWithoutTaskTerms = makeFileRecord({
  relPath: "src/handlers/create.ts",
  role: "route",
  imports: ["../services/invitation-service"],
});
const unrelated = makeFileRecord({
  relPath: "src/services/reporting-service.ts",
  role: "service",
  exports: ["buildWeeklyReport"],
  excerpt: "weekly reporting metrics",
});
const secondUnrelated = makeFileRecord({
  relPath: "src/lib/csv-export.ts",
  role: "source",
  exports: ["toCsv"],
  excerpt: "comma separated export",
});
const files = [
  invitationService,
  invitationTest,
  emailHelper,
  routeWithoutTaskTerms,
  unrelated,
  secondUnrelated,
];

describe("relevance selection", () => {
  it("finds exact path and symbol matches with evidence", () => {
    const ranked = rankFiles(files, tokenizeTask("Add team invitations"));
    const top = ranked.find((entry) => entry.file.relPath === invitationService.relPath);
    expect(top).toBeDefined();
    expect(top?.score).toBeGreaterThan(0);
    expect(top?.confidence).toBe("high");
    expect(top?.reasons.join(" ")).toMatch(/invitation|invite|team/i);
    expect(top?.evidence.length).toBeGreaterThan(0);
  });

  it("adds indirect files that import a strongly matched file", () => {
    const ranked = rankFiles(files, tokenizeTask("Add team invitations"), {
      minRelevanceScore: 5,
    });
    const indirect = ranked.find((entry) => entry.file.relPath === routeWithoutTaskTerms.relPath);
    expect(indirect?.score).toBeGreaterThan(0);
    expect(indirect?.relation).toBe("indirect");
    expect(indirect?.reasons.join(" ")).toContain("imports");
    expect(indirect?.confidence).toBe("medium");
  });

  it("links tests through test associations", () => {
    const related = findRelatedTests(
      [invitationService],
      files,
      tokenizeTask("Add team invitations"),
    );
    expect(related.files.map((file) => file.relPath)).toContain(invitationTest.relPath);
    expect(related.reasons.get(invitationTest.relPath)).toContain("invitation-service.ts");
  });

  it("does not select unrelated files and explains zero relevance", () => {
    const ranked = rankFiles(files, tokenizeTask("Improve marketing analytics dashboards"));
    const selection = selectRelevantFiles(ranked, { maxFiles: 10, minScore: 3 });
    expect(selection.noStrongMatches).toBe(true);
    expect(selection.selected).toEqual([]);
    expect(selection.possibleFiles.every((entry) => entry.score < 3)).toBe(true);
    expect(selection.note).toContain("No strongly relevant files were found");
    expect(selection.note).toContain("Inspect the repository manually");
  });

  it("offers low-confidence candidates only below the threshold", () => {
    const ranked = rankFiles(files, tokenizeTask("Add team invitations"));
    const selection = selectRelevantFiles(ranked, { maxFiles: 10, minScore: 1000 });
    expect(selection.selected).toEqual([]);
    expect(selection.possibleFiles.length).toBeGreaterThan(0);
    expect(selection.possibleFiles.every((entry) => entry.confidence === "low")).toBe(true);
    expect(selection.selected.every((entry) => entry.confidence !== "low")).toBe(true);
    expect(selection.possibleFiles.every((entry) => entry.reasons.length > 0)).toBe(true);
  });

  it("includes low-confidence files only when explicitly requested", () => {
    const ranked = rankFiles(files, tokenizeTask("Add team invitations"));
    const selection = selectRelevantFiles(ranked, {
      maxFiles: 10,
      minScore: 1000,
      includeLowConfidence: true,
    });
    expect(selection.selected.length).toBeGreaterThan(0);
    expect(selection.selected.every((entry) => entry.confidence === "low")).toBe(true);
    expect(selection.note).toContain("--include-low-confidence");
    expect(selection.noStrongMatches).toBe(true);
  });

  it("breaks score ties by repository-relative path", () => {
    const first = makeFileRecord({
      relPath: "src/a/feature.ts",
      exports: ["feature"],
      excerpt: "feature work",
    });
    const second = makeFileRecord({
      relPath: "src/b/feature.ts",
      exports: ["feature"],
      excerpt: "feature work",
    });
    const ranked = rankFiles([second, first], tokenizeTask("Change feature"));
    expect(ranked.slice(0, 2).map((entry) => entry.file.relPath)).toEqual([
      "src/a/feature.ts",
      "src/b/feature.ts",
    ]);
    const again = rankFiles([first, second], tokenizeTask("Change feature"));
    expect(again.map((entry) => entry.file.relPath)).toEqual(
      ranked.map((entry) => entry.file.relPath),
    );
  });

  it("keeps a source file with no signals at zero", () => {
    const plain = makeFileRecord({ relPath: "src/plain.ts", excerpt: "nothing useful here" });
    const ranked = rankFiles([plain], tokenizeTask("Add team invitations"));
    expect(ranked[0]?.score).toBe(0);
    expect(ranked[0]?.confidence).toBe("low");
  });
});
