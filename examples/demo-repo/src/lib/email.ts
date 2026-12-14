export async function sendEmail(to: string, subject: string): Promise<void> {
  if (!to.includes("@")) throw new Error("invalid email address");
  console.log(`email queued for ${to}: ${subject}`);
}
