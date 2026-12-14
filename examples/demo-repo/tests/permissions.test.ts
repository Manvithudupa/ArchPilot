import { describe, expect, it } from "vitest";
import { canChangeRole, canManageTeam } from "../src/lib/permissions";

describe("team permissions", () => {
  it("allows owners and admins to manage members", () => {
    expect(canManageTeam("owner")).toBe(true);
    expect(canManageTeam("admin")).toBe(true);
    expect(canManageTeam("member")).toBe(false);
  });

  it("denies an admin who tries to grant owner", () => {
    expect(canChangeRole("admin", "owner")).toBe(false);
    expect(canChangeRole("owner", "owner")).toBe(true);
  });
});
