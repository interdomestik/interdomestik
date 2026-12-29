import type { TenantTransaction } from '@interdomestik/database';
import { PROVEN_NOT_ACCEPTED, type ProvenNotAccepted } from '@interdomestik/database/constants';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { deliveryRanks, safeFailureCause, type DeliveryCursor } from './delivery-list';
import { projectDeliveryOutcomes } from './outcomes';

const failureCauses = {
  facts_unavailable: 'preparation_failed',
  render_failed: 'preparation_failed',
  transport_deadline_elapsed: 'schedule_expired',
  recipient_missing: 'recipient_ineligible',
  recipient_changed: 'recipient_ineligible',
  recipient_unverified: 'recipient_ineligible',
  recipient_locale_unavailable: 'locale_unavailable',
  email_suppressed: 'recipient_ineligible',
  email_unconfigured: 'transport_unavailable',
  missing_vapid: 'transport_unavailable',
  transport_unavailable: 'transport_unavailable',
  lease_expired: 'schedule_expired',
  smtp_pre_acceptance: 'provider_refused',
  smtp_unreachable: 'transport_unavailable',
  resend_pre_acceptance: 'transport_unavailable',
  resend_rejected: 'provider_refused',
  push_rejected: 'provider_refused',
  subscription_gone: 'provider_refused',
} satisfies Record<ProvenNotAccepted, string>;

it('maps every proven failure code to its displayed cause', () => {
  expect(
    Object.fromEntries(PROVEN_NOT_ACCEPTED.map(code => [code, safeFailureCause(code)]))
  ).toEqual(failureCauses);
});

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
