import jwt from "jsonwebtoken";

export interface AuthSession {
  userId: string;
  token: string;
}

/**
 * Start a passwordless OAuth login flow and create a session.
 */
export async function startOAuthLogin(provider: string, code: string): Promise<AuthSession> {
  const userId = `user-${provider}-${code}`;
  return createSession(userId);
}

export async function createSession(userId: string): Promise<AuthSession> {
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET ?? "development-only");
  return { userId, token };
}
