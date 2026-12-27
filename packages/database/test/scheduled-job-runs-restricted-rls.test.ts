import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';

import { and, eq, sql } from 'drizzle-orm';

import { tenantSettings } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
  type S8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

const JOB = 'membership-renewal-notices';
const CATEGORY = 'scheduled_job_runs';

type AdminTransaction = Parameters<Parameters<S8RestrictedSession['adminDb']['transaction']>[0]>[0];

/** Waits until another connection of this database waits for a lock this transaction holds. */
async function untilBlocked(tx: AdminTransaction, attempts = 200): Promise<void> {
  const [state] = await tx.execute<{ blocked: boolean }>(sql`select exists (
    select from pg_stat_activity
    where datname = current_database() and pg_backend_pid() = any (pg_blocking_pids(pid))
  ) as blocked`);
  if (state.blocked) return;
  assert.ok(attempts > 0, 'the second connection should wait for the row');
  await setTimeout(25);
  await untilBlocked(tx, attempts - 1);
}

// R-11: each scheduled job keeps its last success and its last failure with the causes, per tenant,
// written under the restricted role with exactly the grants of the runtime role on this table.
test('stores the last runs of a scheduled job for its own tenant only', async t => {
  const session = await openS8RestrictedSession(t, { DB_MAX_CONNECTIONS: '1' });
  if (!session) return;
  const { adminDb } = session;
  const { mintTenantAuthority } = await import('../src/tenant-authority');
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  const { readScheduledJobRuns, recordScheduledJobRun } = await import('../src/scheduled-job-runs');
  type Authority = ReturnType<typeof mintTenantAuthority>;
  const record = (authority: Authority, causes: string[]) =>
    withTenantAuthority(authority, tx => recordScheduledJobRun(tx, authority, JOB, causes));
  const read = (authority: Authority) =>
    withTenantAuthority(authority, tx => readScheduledJobRuns(tx, authority));
  const scheduled = (tenantId: string) =>
    mintTenantAuthority({ tenantId, purpose: 'scheduled-work' });
  const admin = (tenantId: string) =>
    mintTenantAuthority({
      tenantId,
      purpose: 'session',
      principal: { userId: 'admin-1', role: 'tenant_admin', branchId: null, agentId: null },
    });
  const runOf = async (tenantId: string) => (await read(admin(tenantId))).at(0);
  let revokeColumns: (() => Promise<void>) | undefined;
  let revokeTable: (() => Promise<void>) | undefined;
  try {
    revokeColumns = await grantColumnPrivileges(adminDb, [
      ['update', 'tenant_settings', ['value', 'updated_at']],
    ]);
    revokeTable = await grantTablePrivileges(adminDb, [['select, insert', 'tenant_settings']]);

    assert.equal(await runOf(MK_TENANT_ID), undefined);
    await record(scheduled(MK_TENANT_ID), []);
    const first = await runOf(MK_TENANT_ID);
    assert.ok(first?.lastSuccessAt);
    assert.equal(first.lastRunAt, first.lastSuccessAt);
    assert.equal(first.lastFailureAt, null);

    // A failure keeps the last success where it was and stores each cause once.
    const causes = ['recipient_missing', 'recipient_missing', 'Alice:2025550100'];
    await record(scheduled(MK_TENANT_ID), causes);
    const failed = await runOf(MK_TENANT_ID);
    assert.equal(failed?.lastSuccessAt, first.lastSuccessAt);
    assert.ok(failed?.lastFailureAt && failed.lastFailureAt > first.lastRunAt);
    assert.equal(failed.lastRunAt, failed.lastFailureAt);
    assert.deepEqual(failed.lastFailureCauses, ['recipient_missing', 'unknown']);

    await record(scheduled(MK_TENANT_ID), []);
    const again = await runOf(MK_TENANT_ID);
    assert.ok(again?.lastSuccessAt && again.lastSuccessAt > failed.lastFailureAt);
    assert.equal(again.lastFailureAt, failed.lastFailureAt);

    // A run that waited for a later one never moves the last success back.
    let waiting: Promise<void> | undefined;
    const [later] = await adminDb.transaction(async tx => {
      const mine = and(
        eq(tenantSettings.tenantId, MK_TENANT_ID),
        eq(tenantSettings.category, CATEGORY)
      );
      await tx.select({ id: tenantSettings.id }).from(tenantSettings).where(mine).for('update');
      waiting = record(scheduled(MK_TENANT_ID), []);
      await untilBlocked(tx);
      return tx
        .update(tenantSettings)
        .set({
          value: sql`${tenantSettings.value} || jsonb_build_object('lastSuccessAt', clock_timestamp())`,
        })
        .where(mine)
        .returning({ value: tenantSettings.value });
    });
    await waiting;
    const final = await runOf(MK_TENANT_ID);
    const laterAt = Date.parse(String(later.value.lastSuccessAt));
    assert.ok(final?.lastSuccessAt && Date.parse(final.lastSuccessAt) >= laterAt);

    // One row per tenant and job; another tenant neither sees nor changes it.
    assert.equal(await runOf(KS_TENANT_ID), undefined);
    await record(scheduled(KS_TENANT_ID), ['unexpected_error']);
    assert.deepEqual(await runOf(MK_TENANT_ID), final);
    assert.equal((await runOf(KS_TENANT_ID))?.lastSuccessAt, null);
    const rows = await adminDb
      .select({ tenantId: tenantSettings.tenantId })
      .from(tenantSettings)
      .where(eq(tenantSettings.category, CATEGORY));
    assert.deepEqual(
      rows.map(row => row.tenantId).sort((a, b) => a.localeCompare(b)),
      [KS_TENANT_ID, MK_TENANT_ID]
    );

    // The clock was corrected back behind the last failure: the new cause is stored all the same,
    // and the time does not go back.
    const kosovo = and(
      eq(tenantSettings.tenantId, KS_TENANT_ID),
      eq(tenantSettings.category, CATEGORY)
    );
    await adminDb
      .update(tenantSettings)
      .set({
        value: sql`${tenantSettings.value} || jsonb_build_object('lastFailureAt', clock_timestamp() + interval '1 minute')`,
      })
      .where(kosovo);
    const ahead = await runOf(KS_TENANT_ID);
    await record(scheduled(KS_TENANT_ID), ['recipient_missing']);
    const corrected = await runOf(KS_TENANT_ID);
    assert.deepEqual(corrected?.lastFailureCauses, ['recipient_missing']);
    assert.equal(corrected.lastFailureAt, ahead?.lastFailureAt);

    // A write that changes no row is a failed write.
    await adminDb.execute(
      sql`create function public.test_skip_job_run() returns trigger language plpgsql as 'begin return null; end'`
    );
    try {
      await adminDb.execute(
        sql`create trigger test_skip_job_run before update on public.tenant_settings
          for each row execute function public.test_skip_job_run()`
      );
      await assert.rejects(record(scheduled(KS_TENANT_ID), ['mail']), /was not stored/);
    } finally {
      await adminDb.execute(sql`drop function public.test_skip_job_run() cascade`);
    }
    assert.deepEqual(await runOf(KS_TENANT_ID), corrected);

    // Only scheduled work writes; an unreadable row is an error, never "no run".
    await assert.rejects(record(admin(MK_TENANT_ID), []), /scheduled work/i);
    await adminDb
      .update(tenantSettings)
      .set({ value: { lastSuccessAt: 'yesterday' } })
      .where(eq(tenantSettings.category, CATEGORY));
    await assert.rejects(read(admin(MK_TENANT_ID)), /Malformed scheduled job run/);
  } finally {
    await adminDb.delete(tenantSettings).where(eq(tenantSettings.category, CATEGORY));
    await revokeTable?.();
    await revokeColumns?.();
    await session.close();
  }
});
