import { z } from 'zod';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

export const auditLogSearchFields = {
  cursor: z
    .strictObject({
      createdAt: z.iso.datetime({ offset: true }),
      id: z.string().min(1).max(128),
    })
    .optional(),
  action: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9_.:-]+$/)
    .optional(),
  from: day.optional(),
  to: day.optional(),
};
