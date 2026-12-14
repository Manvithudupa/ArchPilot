import { sendEmail } from "../lib/email";

export interface Invitation {
  teamId: string;
  email: string;
}

export async function inviteTeamMember(teamId: string, email: string): Promise<Invitation> {
  const invitation = { teamId, email };
  await sendEmail(email, `Join team ${teamId}`);
  return invitation;
}
