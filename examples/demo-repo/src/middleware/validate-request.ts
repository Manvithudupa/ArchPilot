import { z, type ZodType } from "zod";

/**
 * Input validation for request bodies. Every route must validate input before
 * it calls a service.
 */
export function validateRequest<T>(schema: ZodType<T>, body: unknown): T {
  return schema.parse(body);
}

export const invitationSchema = z.object({
  email: z.string().email(),
  teamId: z.string().min(1),
});
