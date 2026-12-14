import { Router } from "express";
import { invitationSchema, validateRequest } from "../middleware/validate-request";
import { inviteTeamMember } from "../services/invitation-service";

export const invitationRouter = Router();

invitationRouter.post("/teams/:teamId/invitations", async (request, response) => {
  const body = validateRequest(invitationSchema, request.body);
  await inviteTeamMember(request.params.teamId, body.email);
  response.status(201).json({ ok: true });
});
