import { describe, expect, it } from "vitest";
import { updateUserRole } from "../src/services/user-service";

describe("updateUserRole", () => {
  it("rejects a member who tries to change a role", async () => {
    const user = { id: "user-1", email: "person@example.com", provider: "local", createdAt: "" };
    await expect(updateUserRole("member", user, "admin")).rejects.toThrow(/cannot change/);
  });
});
