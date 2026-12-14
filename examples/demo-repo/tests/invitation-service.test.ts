import { describe, expect, it } from "vitest";
import { inviteTeamMember } from "../src/services/invitation-service";

describe("inviteTeamMember", () => {
  it("returns the team invitation", async () => {
    const invitation = await inviteTeamMember("team-1", "person@example.com");
    expect(invitation.teamId).toBe("team-1");
    expect(invitation.email).toBe("person@example.com");
  });
});
