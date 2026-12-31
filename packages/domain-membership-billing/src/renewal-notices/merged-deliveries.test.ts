import type { TenantTransaction } from '@interdomestik/database';
import { membershipRenewalNotices, sponsorMailOutbox } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { saveDeliveryInTx } from '../expiry-deliveries/delivery-queries';
import type { ExpiryDeliveryState } from '../expiry-deliveries/types';
import { mailFinishValues } from '../sponsors/mail-outbox';
import { projectBillingDeliveries } from './merged-deliveries';

function reader() {
  const query = vi.fn<(table: unknown, predicate: ReturnType<PgDialect['sqlToQuery']>) => void>();
  const limit = vi.fn().mockResolvedValue([]);
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: (predicate: Parameters<PgDialect['sqlToQuery']>[0]) => {
          query(table, new PgDialect().sqlToQuery(predicate));
          return { orderBy: () => ({ limit }) };
        },
      }),
    }),
  } as unknown as TenantTransaction;
  return { tx, query, limit };
}

it.each([
  ['admin', 'access', 1],
  ['super_admin', 'access', 1],
  ['tenant_admin', 'access', 1],
  ['tenant_admin', 'home', 3],
] as const)('admits the correct source set for %s in %s', async (role, accessTenantId, count) => {
  const authority = mintTestTenantAuthority('home', {
    accessTenantId,
    userId: 'operator',
    role,
    purpose: 'session',
  });
  const { tx, query, limit } = reader();
  await projectBillingDeliveries(tx, authority, { status: 'unconfirmed', limit: 25 });
  expect(query).toHaveBeenCalledTimes(count);
  const [[firstTable, firstPredicate]] = query.mock.calls;
  expect(firstTable).toBe(sponsorMailOutbox);
  expect(firstPredicate).toMatchObject({
    params: expect.arrayContaining([accessTenantId, 'renewal_notice']),
    sql: expect.stringContaining('"kind" <>'),
  });
  if (count === 3) {
    const [, [secondTable], [, thirdPredicate]] = query.mock.calls;
    expect(secondTable).toBe(membershipRenewalNotices);
    expect(thirdPredicate.sql).toContain('"kind" =');
  }
  expect(limit.mock.calls).toEqual(Array.from({ length: count }, () => [26]));
});

it('partitions expired authorized notices by stored refusal and preserves known causes', async () => {
  const authority = mintTestTenantAuthority('home', {
    userId: 'operator',
    role: 'tenant_admin',
    purpose: 'session',
  });
  const failed = reader();
  failed.limit.mockResolvedValueOnce([
    { code: 'resend_rejected' },
    { code: 'email_suppressed' },
    { code: 'smtp_pre_acceptance' },
    { code: 'resend_pre_acceptance' },
  ]);
  const failedRows = await projectBillingDeliveries(failed.tx, authority, {
    status: 'failed',
    limit: 25,
  });
  const [[, failedPredicate]] = failed.query.mock.calls;
  expect(failedPredicate.params).toEqual(expect.arrayContaining(['claimed', 'resend_rejected']));
  expect(failedPredicate.params).not.toContain('lease_expired');
  expect(failedPredicate.params).not.toContain('smtp_unreachable');
  expect(failedRows.map(row => row.cause)).toEqual([
    'provider_refused',
    'recipient_ineligible',
    'transport_unavailable',
    'transport_unavailable',
  ]);

  const held = reader();
  held.limit
    .mockResolvedValueOnce([{ code: 'send_failed' }, { code: 'send_exception' }])
    .mockResolvedValueOnce([{ code: null }, { code: 'timeout' }, { code: 'lease_expired' }]);
  const heldRows = await projectBillingDeliveries(held.tx, authority, {
    status: 'unconfirmed',
    limit: 25,
  });
  const [, [, heldPredicate]] = held.query.mock.calls;
  expect(heldPredicate.sql).toContain('NOT coalesce');
  expect(heldPredicate.params).not.toContain('lease_expired');
  expect(heldRows.map(row => row.cause)).toEqual([
    'acceptance_unknown',
    'acceptance_unknown',
    'finish_missing',
    'acceptance_unknown',
    'acceptance_unknown',
  ]);
});

it('stores a guard-compatible SMTP failure for individual renewal delivery', async () => {
  const timestamp = '2026-12-01T00:00:00Z';
  const now = Date.parse(timestamp);
  const authorization = { leaseToken: 'lease', authorizedAt: now, transportDeadline: now + 500 };
  const metadata: ExpiryDeliveryState = {
    state: 'claimed',
    attempts: 1,
    nextAttemptAt: now,
    terminalAt: null,
    lease: { token: null, expiresAt: now + 10_000 },
    authorization,
    code: null,
  };
  const set = vi.fn(() => ({
    where: () => ({
      returning: () =>
        Promise.resolve([
          {
            clock: now,
            authorizedAt: timestamp,
            transportDeadline: new Date(authorization.transportDeadline).toISOString(),
          },
        ]),
    }),
  }));
  const tx = { update: () => ({ set }) } as unknown as TenantTransaction;
  const saved = await saveDeliveryInTx(
    tx,
    { tenantId: 'home', periodId: 'notice', reference: 'opaque', clock: now, metadata },
    { ...metadata, code: 'smtp_unreachable' },
    { leaseToken: 'lease', timeoutMs: 500, finishReserveMs: 1000 }
  );
  expect(set).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ lastErrorCode: 'smtp_pre_acceptance', finishLease: 'lease' })
  );
  expect(saved?.state.code).toBe('smtp_pre_acceptance');
});

it.each([
  { kind: 'activation', expectedKind: 'activation', endsWith: 'facts_unavailable' },
  { kind: 'renewal_notice', expectedKind: 'company_renewal', endsWith: 'facts_unavailable' },
  { kind: 'activation', expectedKind: 'activation', endsWith: null },
  { kind: 'renewal_notice', expectedKind: 'company_renewal', endsWith: null },
] as const)('holds $kind with last code $endsWith after uncertain acceptance', async scenario => {
  const authority = mintTestTenantAuthority('home', {
    userId: 'operator',
    role: 'tenant_admin',
    purpose: 'session',
  });
  const now = new Date('2026-12-01T00:00:00Z');
  const first = mailFinishValues(7, { state: 'error', code: 'send_exception' }, now);
  expect(first.state).toBe('queued');
  const second = scenario.endsWith
    ? mailFinishValues(8, { state: 'error', code: scenario.endsWith }, now)
    : { state: 'claimed', lastErrorCode: null };
  expect(second.state).toBe(scenario.endsWith ? 'failed' : 'claimed');
  const row = { kind: scenario.kind, attempts: 8, code: second.lastErrorCode };

  const failed = reader();
  expect(
    await projectBillingDeliveries(failed.tx, authority, { status: 'failed', limit: 25 })
  ).toEqual([]);
  expect(failed.query).toHaveBeenCalledOnce();
  const [[failedTable]] = failed.query.mock.calls;
  expect(failedTable).toBe(membershipRenewalNotices);

  const held = reader();
  const index = scenario.kind === 'renewal_notice' ? 2 : 0;
  held.limit.mockImplementation(() =>
    Promise.resolve(held.query.mock.calls.length - 1 === index ? [row] : [])
  );
  const cursor = {
    createdAt: '2026-12-01T00:00:00.000000Z',
    rank: 3,
    id: 'p',
    status: 'unconfirmed',
  } as const;
  expect(
    await projectBillingDeliveries(held.tx, authority, { status: 'unconfirmed', limit: 25, cursor })
  ).toMatchObject([{ kind: scenario.expectedKind, cause: 'acceptance_unknown', attempts: 8 }]);
  const [, predicate] = held.query.mock.calls[index];
  expect(predicate.params).toEqual(expect.arrayContaining(['failed', 'claimed', cursor.createdAt]));
  expect(predicate.params.includes(cursor.id)).toBe(index === 0);
  expect(predicate.sql).toContain('"lease_until" <= statement_timestamp()');
  expect(predicate.sql).not.toContain('"last_error_code"');
});

it.each([
  ['staff', 'session'],
  ['tenant_admin', 'test'],
] as const)('refuses %s under %s authority before querying', async (role, purpose) => {
  const authority = mintTestTenantAuthority('home', { userId: 'operator', role, purpose });
  const { tx, query } = reader();
  await expect(
    projectBillingDeliveries(tx, authority, { status: 'failed', limit: 25 })
  ).rejects.toThrow();
  expect(query).not.toHaveBeenCalled();
});

it('projects held and expired dispatching sponsor rows without exposing their codes', async () => {
  const authority = mintTestTenantAuthority('home', {
    userId: 'operator',
    role: 'tenant_admin',
    purpose: 'session',
  });
  const { tx, query, limit } = reader();
  limit.mockResolvedValueOnce([
    { id: 'held', kind: 'activation', state: 'unconfirmed' },
    { id: 'expired', kind: 'activation', state: 'dispatching' },
  ]);
  const rows = await projectBillingDeliveries(tx, authority, { status: 'unconfirmed', limit: 1 });
  expect(rows).toMatchObject([
    { id: 'held', rank: 3, cause: 'acceptance_unknown', redrive: false },
    { id: 'expired', rank: 3, cause: 'finish_missing', redrive: false },
  ]);
  for (const index of [0, 2]) {
    const [, predicate] = query.mock.calls[index];
    expect(predicate.sql).toContain('"state"::text = \'unconfirmed\'');
    expect(predicate.sql).toContain(
      '"state"::text = \'dispatching\' and "sponsor_mail_outbox"."lease_until" <= statement_timestamp()'
    );
    expect(predicate.params[0]).toBe('home');
  }
  expect(limit.mock.calls).toEqual([[2], [2], [2]]);
});
