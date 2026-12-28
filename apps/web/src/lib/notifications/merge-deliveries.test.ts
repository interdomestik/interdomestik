import { expect, it } from 'vitest';
import { mergeDeliveryLists } from './merge-deliveries';

it('keeps microseconds, ranks and PostgreSQL C ordering through a tie cursor', () => {
  const stamp = '2026-12-01T08:00:00.123456Z';
  const rows = [
    { createdAt: stamp, rank: 1, id: 'late-in-low-rank' },
    { createdAt: stamp, rank: 4, id: 'z' },
    { createdAt: stamp, rank: 4, id: 'ä' },
    { createdAt: '2026-12-01T08:00:00.123457Z', rank: 1, id: 'one-microsecond-newer' },
    { createdAt: stamp, rank: 5, id: 'high-rank' },
  ] as const;
  const result = mergeDeliveryLists([...rows], { status: 'unconfirmed', limit: 3 });
  expect(result.items.map(row => row.id)).toEqual(['one-microsecond-newer', 'high-rank', 'ä']);
  expect(result.cursor).toEqual({ createdAt: stamp, rank: 4, id: 'ä', status: 'unconfirmed' });
});
