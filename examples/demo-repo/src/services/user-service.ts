import type { User } from "../models/user";
import { canChangeRole, type Role } from "../lib/permissions";

export async function updateUserRole(actorRole: Role, user: User, nextRole: Role): Promise<User> {
  if (!canChangeRole(actorRole, nextRole)) {
    throw new Error("actor cannot change this role");
  }
  return { ...user };
}
