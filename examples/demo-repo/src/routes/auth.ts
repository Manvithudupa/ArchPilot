import { Router } from "express";
import { startOAuthLogin } from "../services/auth-service";

export const authRouter = Router();

authRouter.post("/oauth", async (request, response) => {
  const { provider, code } = request.body as { provider?: string; code?: string };
  if (!provider || !code) {
    response.status(400).json({ error: "provider and code are required" });
    return;
  }
  const session = await startOAuthLogin(provider, code);
  response.json(session);
});
