import { deliveryCursor, deliveryView } from '@/lib/notifications/failed-deliveries-query';

type QueryValue = string | string[];

export type DeliveryQuery = Readonly<{
  status?: QueryValue;
  createdAt?: QueryValue;
  id?: QueryValue;
  rank?: QueryValue;
  cursorStatus?: QueryValue;
}>;

export function parseFailedDeliveriesCursor(query: DeliveryQuery = {}) {
  const { status, id, createdAt, rank, cursorStatus } = query;
  const selected = deliveryView.safeParse(status ?? 'failed');
  if (!selected.success) return { status: 'failed' as const, success: false as const };
  if ([id, createdAt, rank, cursorStatus].every(value => value === undefined)) {
    return { status: selected.data, success: true as const, data: undefined };
  }
  const cursor = deliveryCursor.safeParse({
    id,
    createdAt,
    rank: typeof rank === 'string' && /^[1-5]$/.test(rank) ? Number(rank) : undefined,
    status: cursorStatus,
  });
  if (!cursor.success || cursor.data.status !== selected.data) {
    return { status: selected.data, success: false as const };
  }
  return { status: selected.data, success: true as const, data: cursor.data };
}
