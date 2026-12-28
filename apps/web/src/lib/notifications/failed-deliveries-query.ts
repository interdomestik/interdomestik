import { z } from 'zod';

export const deliveryView = z.enum(['failed', 'unconfirmed']);
export const deliveryCursor = z.strictObject({
  createdAt: z.iso.datetime({ precision: 6 }),
  id: z.string().min(1).max(128),
  rank: z.literal([1, 2, 3, 4, 5]),
  status: deliveryView,
});

export const deliveryListInput = z.strictObject({
  limit: z.number().int().min(1).max(50),
  status: deliveryView,
  cursor: deliveryCursor.optional(),
});
