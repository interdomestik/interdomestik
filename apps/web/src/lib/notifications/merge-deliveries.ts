import type {
  DeliveryCursor,
  DeliveryPage,
} from '@interdomestik/domain-communications/notification-deliveries';

type MergeKey = Pick<DeliveryCursor, 'createdAt' | 'rank' | 'id'>;

export function mergeDeliveryLists<T extends MergeKey>(rows: T[], page: DeliveryPage) {
  const sorted = rows
    .map(row => ({ row, bytes: Buffer.from(row.id, 'utf8') }))
    .sort((a, b) => {
      if (a.row.createdAt !== b.row.createdAt) return a.row.createdAt < b.row.createdAt ? 1 : -1;
      return b.row.rank - a.row.rank || Buffer.compare(b.bytes, a.bytes);
    });
  const items = sorted.slice(0, page.limit).map(({ row }) => row);
  const last = items.at(-1);
  const cursor: DeliveryCursor | null =
    sorted.length > page.limit && last
      ? { createdAt: last.createdAt, rank: last.rank, id: last.id, status: page.status }
      : null;
  return { items, cursor };
}
