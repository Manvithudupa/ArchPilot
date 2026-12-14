export type Role = "owner" | "admin" | "member";

/**
 * Team owners and admins can manage members. A member cannot manage the team.
 */
export function canManageTeam(role: Role): boolean {
  return role === "owner" || role === "admin";
}

/**
 * Only an owner can grant the owner role. Admins can manage other roles.
 */
export function canChangeRole(actorRole: Role, nextRole: Role): boolean {
  if (!canManageTeam(actorRole)) return false;
  if (nextRole === "owner" && actorRole !== "owner") return false;
  return true;
}
