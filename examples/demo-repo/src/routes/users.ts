import { Router } from "express";
import { z } from "zod";
import { updateUserRole } from "../services/user-service";
import { validateRequest } from "../middleware/validate-request";

const roleSchema = z.object({
  role: z.enum(["owner", "admin", "member"]),
});

export const userRouter = Router();

userRouter.patch("/users/:userId/role", async (request, response) => {
  const body = validateRequest(roleSchema, request.body);
  const user = { id: request.params.userId, email: "", provider: "local", createdAt: "" };
  const updated = await updateUserRole(request.body.actorRole ?? "member", user, body.role);
  response.json(updated);
});
