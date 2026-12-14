import { z } from 'zod';

export const observedVersionSchema = z
  .string()
  .length(26)
  .regex(
    /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}$/
  );

export const verifyCashSchema = z.strictObject({
  attemptId: z.string().min(1).max(200).regex(/^\S+$/),
  decision: z.enum(['approve', 'reject', 'needs_info']),
  observedVersion: observedVersionSchema,
  note: z.string().max(2000).optional(),
  key: z
    .string()
    .length(36)
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    .optional(),
});

export const resubmitCashSchema = z.strictObject({
  attemptId: z.string(),
  note: z.string().optional(),
});

export const resendActivationInviteSchema = z.object({
  attemptId: z.string().min(1),
});
