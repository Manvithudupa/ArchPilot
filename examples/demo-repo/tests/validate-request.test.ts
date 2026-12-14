import { describe, expect, it } from "vitest";
import { invitationSchema, validateRequest } from "../src/middleware/validate-request";

describe("validateRequest", () => {
  it("accepts a valid invitation", () => {
    const body = validateRequest(invitationSchema, {
      email: "person@example.com",
      teamId: "team-1",
    });
    expect(body.email).toBe("person@example.com");
  });
});
