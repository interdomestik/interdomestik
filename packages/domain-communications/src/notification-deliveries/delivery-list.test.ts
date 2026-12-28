import { notificationDeliveries as deliveries } from '@interdomestik/database/schema';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import { deliveryOrder, deliveryRanks, type DeliveryCursor } from './delivery-list';

it('includes exact timestamp ties by source rank and limits same-source ties by C-collated ID', () => {
  const cursor: DeliveryCursor = {
    id: 'edge',
    createdAt: '2026-12-01T08:00:00.123456Z',
    rank: deliveryRanks.sponsor,
    status: 'failed',
  };
  const dialect = new PgDialect();
  const lower = deliveryOrder(deliveries.createdAt, deliveries.id, deliveryRanks.outcome, cursor);
  const equal = deliveryOrder(deliveries.createdAt, deliveries.id, deliveryRanks.sponsor, cursor);
  const higher = deliveryOrder(deliveries.createdAt, deliveries.id, deliveryRanks.company, cursor);
  expect(dialect.sqlToQuery(lower.before!)).toMatchObject({
    sql: expect.stringContaining('"created_at" ='),
    params: [cursor.createdAt, cursor.createdAt],
  });
  expect(dialect.sqlToQuery(equal.before!)).toMatchObject({
    sql: expect.stringContaining('COLLATE "C" <'),
    params: [cursor.createdAt, cursor.createdAt, cursor.id],
  });
  expect(dialect.sqlToQuery(higher.before!)).toMatchObject({
    sql: expect.stringContaining('"created_at" <'),
    params: [cursor.createdAt],
  });
});
