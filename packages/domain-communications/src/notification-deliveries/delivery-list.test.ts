import type { TenantTransaction } from '@interdomestik/database';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { deliveryRanks, type DeliveryCursor } from './delivery-list';
import { projectDeliveryOutcomes } from './outcomes';

it.each([
  [deliveryRanks.sponsor, '"created_at" =', 2, false],
  [deliveryRanks.outcome, 'COLLATE "C" <', 2, true],
  [deliveryRanks.claim, '"created_at" <', 1, false],
] as const)(
  'paginates the outcome query against cursor rank %s',
  async (rank, fragment, timeCount, idTie) => {
    const cursor: DeliveryCursor = {
      id: 'edge',
      createdAt: '2026-12-01T08:00:00.123456Z',
      rank,
      status: 'failed',
    };
    const where = vi.fn((_predicate: Parameters<PgDialect['sqlToQuery']>[0]) => ({
      orderBy: () => ({ limit: () => Promise.resolve([]) }),
    }));
    const tx = { select: () => ({ from: () => ({ where }) }) } as unknown as TenantTransaction;

    await projectDeliveryOutcomes(tx, { status: 'failed', limit: 25, cursor });

    const [[predicate]] = where.mock.calls;
    const { sql, params } = new PgDialect().sqlToQuery(predicate);
    expect(sql).toContain(fragment);
    expect(params.filter(value => value === cursor.createdAt)).toHaveLength(timeCount);
    expect(params.includes(cursor.id)).toBe(idTie);
  }
);
