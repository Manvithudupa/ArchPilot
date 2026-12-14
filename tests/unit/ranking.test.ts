import { describe, expect, it } from "vitest";
import { findRelatedTests, rankFiles } from "../../src/ranking/rank.js";
import { tokenizeTask } from "../../src/ranking/tokenize.js";
import { makeFileRecord } from "../helpers/repo.js";

describe("task ranking", () => {
  const invitationService = makeFileRecord({
    relPath: "src/services/invitation-service.ts",
    role: "service",
    exports: ["inviteTeamMember"],
    symbols: ["inviteTeamMember", "sendInvitationEmail"],
    imports: ["../lib/email"],
    excerpt: "send team invitations by email",
    testAssociation: ["tests/invitation-service.test.ts"],
  });
  const paymentService = makeFileRecord({
    relPath: "src/services/payment-service.ts",
    role: "service",
    exports: ["chargeCustomer"],
    excerpt: "billing and payments",
  });
  const authService = makeFileRecord({
    relPath: "src/services/passwordless-auth-service.ts",
    role: "service",
    exports: ["startPasswordlessLogin"],
    excerpt: "passwordless login and sessions",
  });
  const emailHelper = makeFileRecord({
    relPath: "src/lib/email.ts",
    role: "source",
    exports: ["sendEmail"],
    excerpt: "email delivery helper",
  });
  const testFile = makeFileRecord({
    relPath: "tests/invitation-service.test.ts",
    role: "test",
    isTest: true,
    exports: [],
    symbols: ["inviteTeamMember"],
  });
  const files = [invitationService, paymentService, authService, emailHelper, testFile];

  it("ranks task-relevant files first with explicit reasons", () => {
    const terms = tokenizeTask("Add team invitations");
    const ranked = rankFiles(files, terms);
    expect(ranked[0]?.file.relPath).toBe("src/services/invitation-service.ts");
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score ?? 0);
    expect(ranked[0]?.reasons.length).toBeGreaterThan(0);
    expect(ranked[0]?.reasons.join(" ")).toMatch(/invitation|invite|team/i);
  });

  it("uses synonyms such as login and authentication", () => {
    const ranked = rankFiles(files, tokenizeTask("Add passwordless login"));
    expect(ranked[0]?.file.relPath).toBe("src/services/passwordless-auth-service.ts");
  });

  it("is deterministic", () => {
    const first = rankFiles(files, tokenizeTask("Refactor the payment service")).map(
      (entry) => entry.file.relPath,
    );
    const second = rankFiles(files, tokenizeTask("Refactor the payment service")).map(
      (entry) => entry.file.relPath,
    );
    expect(first).toEqual(second);
  });

  it("finds related tests from associations and names", () => {
    const terms = tokenizeTask("Add team invitations");
    const related = findRelatedTests([invitationService], files, terms);
    expect(related.files.map((file) => file.relPath)).toContain("tests/invitation-service.test.ts");
    expect(related.reasons.get("tests/invitation-service.test.ts")).toMatch(/tests|matches/i);
  });

  it("boosts test files when the task asks for tests", () => {
    const ranked = rankFiles(files, tokenizeTask("Add tests for invitations"));
    expect(ranked[0]?.file.relPath).toBe("tests/invitation-service.test.ts");
  });
});
