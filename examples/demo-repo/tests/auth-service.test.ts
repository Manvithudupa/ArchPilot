import { describe, expect, it } from "vitest";
import { startOAuthLogin } from "../src/services/auth-service";

describe("startOAuthLogin", () => {
  it("creates a session for the provider", async () => {
    const session = await startOAuthLogin("github", "code-123");
    expect(session.userId).toContain("github");
    expect(session.token.length).toBeGreaterThan(10);
  });
});
