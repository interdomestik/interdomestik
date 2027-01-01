import assert from 'node:assert/strict';

import type { TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { sql } from 'drizzle-orm';
import { vi, type TestContext } from 'vitest';

import { role } from '../../../../database/test/wp11-notification-deliveries-rls.fixture';
import {
  recipientScratchMissing,
  seedRecipient,
  tenantA,
  tenantB,
  withVerifiedRecipientDatabase,
} from '../../../../database/test/wp11-verified-recipient-rls.fixture';
import { paymentPortTestScheduledAuthority } from '../../../../database/test/exchange-rates.fixture';
import type {
  ExpiryDeliveryKey,
  ExpiryDeliveryRecord,
  ExpiryDeliveryState,
  ExpirySaved,
  ExpirySaveContext,
} from '../types';

type TransactionModule = typeof import('@interdomestik/database/tenant-authority-context');

/** The transaction module with `withTenantAuthority` wrapped in a spy that still calls through. */
export function spyOnTransactions(actual: TransactionModule): TransactionModule {
  const withTenantAuthority = vi.fn(
    actual.withTenantAuthority
  ) as typeof actual.withTenantAuthority;
  return { ...actual, withTenantAuthority };
}

/** The locked read and the authorization write may sample the store clock at different times. */
export const fixtureClock = { now: () => Date.now(), authorizationSample: null as number | null };

type FixtureAdmin = Parameters<Parameters<typeof withVerifiedRecipientDatabase>[1]>[0]['admin'];
type ExpiryFixture = {
  admin: FixtureAdmin;
  email: string;
  enqueue: (periodId: string, memberId?: string | null, periodEnd?: string) => Promise<void>;
  record: (periodId: string) => Promise<ExpiryDeliveryState>;
  authority: TenantAuthority;
};

const queued: ExpiryDeliveryState = {
  state: 'queued',
  attempts: 0,
  nextAttemptAt: 0,
  terminalAt: null,
  lease: null,
  authorization: null,
  code: null,
};

export const recipientId = 'expiry-member';
export const foreignId = 'expiry-foreign';
export const staffId = 'expiry-staff';
export const absentId = 'expiry-absent';

export function withExpiryFixture(
  maxConnections: number,
  run: (
    fixture: Awaited<ReturnType<typeof expiryFixture>> & {
      appPoolSize: () => number | undefined;
    }
  ) => Promise<void>
) {
  return withVerifiedRecipientDatabase(maxConnections, async ({ admin, appPoolSize }) => {
    await run({ ...(await expiryFixture(admin)), appPoolSize });
  });
}

async function expiryFixture(admin: FixtureAdmin): Promise<ExpiryFixture> {
  const email = await seedRecipient(admin, tenantA, recipientId);
  await seedRecipient(admin, tenantA, staffId, { roleName: 'staff' });
  await seedRecipient(admin, tenantB, foreignId);
  // These scratch relations supply the transaction helpers for the proof.
  await admin.unsafe(`
    create table expiry_fixture_gate (tenant_id text primary key, enabled boolean not null);
    create table expiry_fixture_period (
      tenant_id text not null, period_id text not null, member_id text, period_end text not null,
      primary key (tenant_id, period_id)
    );
    create table expiry_fixture_delivery (
      tenant_id text not null, period_id text not null, reference text not null, metadata jsonb not null,
      primary key (tenant_id, period_id)
    );
    grant select, update (enabled) on expiry_fixture_gate to ${role};
    grant select, update (member_id) on expiry_fixture_period to ${role};
    grant select, update (metadata) on expiry_fixture_delivery to ${role};
  `);
  await admin`insert into expiry_fixture_gate values (${tenantA}, true)`;

  async function enqueue(
    periodId: string,
    memberId: string | null = recipientId,
    periodEnd = '2099-01-01'
  ) {
    await admin`insert into expiry_fixture_period values (${tenantA}, ${periodId}, ${memberId}, ${periodEnd})
      on conflict do nothing`;
    // The Drizzle migrator leaves the admin client expecting serialized JSON parameters.
    await admin`insert into expiry_fixture_delivery
      values (${tenantA}, ${periodId}, ${`opaque-${periodId}`}, ${JSON.stringify(queued)}::jsonb)
      on conflict do nothing`;
  }

  async function record(periodId: string) {
    const [row] = await admin<{ metadata: ExpiryDeliveryState }[]>`
      select metadata from expiry_fixture_delivery
      where tenant_id = ${tenantA} and period_id = ${periodId}`;
    assert.ok(row);
    return row.metadata;
  }

  return {
    admin,
    email,
    enqueue,
    record,
    authority: paymentPortTestScheduledAuthority(tenantA),
  };
}

export async function gateInTx(tx: TenantTransaction, tenantId: string) {
  const [row] = await tx.execute<{ enabled: boolean }>(sql`
    select enabled from expiry_fixture_gate where tenant_id = ${tenantId} for share`);
  return row?.enabled === true;
}

export async function lockEligiblePeriodInTx(
  tx: TenantTransaction,
  { tenantId, periodId }: ExpiryDeliveryKey
) {
  const [row] = await tx.execute<{ memberId: string | null; periodEnd: string }>(sql`
    select member_id as "memberId", period_end as "periodEnd" from expiry_fixture_period
    where tenant_id = ${tenantId} and period_id = ${periodId} for share`);
  return row ?? null;
}

export async function lockDeliveryInTx(
  tx: TenantTransaction,
  { tenantId, periodId }: ExpiryDeliveryKey
) {
  const [row] = await tx.execute<{ reference: string; metadata: ExpiryDeliveryState }>(sql`
    select reference, metadata from expiry_fixture_delivery
    where tenant_id = ${tenantId} and period_id = ${periodId} for update`);
  return row ? { tenantId, periodId, clock: fixtureClock.now(), ...row } : null;
}

export async function saveDeliveryInTx(
  tx: TenantTransaction,
  locked: ExpiryDeliveryRecord,
  next: ExpiryDeliveryState,
  context: ExpirySaveContext
): Promise<ExpirySaved | null> {
  // The presented lease token must be the stored one (the store compares it, as the notice table does).
  if (context.leaseToken !== null && locked.metadata.lease?.token !== context.leaseToken) {
    return null;
  }
  const rows = await tx.execute(sql`
    update expiry_fixture_delivery set metadata = ${JSON.stringify(next)}::jsonb
    where tenant_id = ${locked.tenantId} and period_id = ${locked.periodId}
    and metadata = ${JSON.stringify(locked.metadata)}::jsonb
    returning period_id`);
  const authorizing = locked.metadata.authorization === null && next.authorization !== null;
  const clock = authorizing ? (fixtureClock.authorizationSample ?? locked.clock) : locked.clock;
  return rows.length === 1 ? { state: next, clock } : null;
}

type ExpiryBody = Parameters<typeof withExpiryFixture>[1];

/**
 * The body of one database-backed case: skipped without the scratch server, otherwise run in the
 * fixture. The test file calls `it(...)` itself and passes this as the test function.
 */
export function expiryRun(maxConnections: number, body: ExpiryBody) {
  return async (context: TestContext) => {
    if (process.env.BILLING_RLS_INTEGRATION !== '1') {
      return context.skip('Requires the restricted-role billing RLS lane');
    }
    const skip = recipientScratchMissing();
    if (skip) return context.skip(skip);
    await withExpiryFixture(maxConnections, body);
  };
}
