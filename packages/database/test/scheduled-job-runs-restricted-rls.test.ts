import assert from 'node:assert/strict';
import test from 'node:test';

import { eq } from 'drizzle-orm';

import { tenantSettings } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

const JOB = 'membership-renewal-notices';
const CATEGORY = 'scheduled_job_runs';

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
    const causes = ['recipient_missing', 'recipient_missing', 'resend_rejected'];
    await record(scheduled(MK_TENANT_ID), causes);
    const failed = await runOf(MK_TENANT_ID);
    assert.equal(failed?.lastSuccessAt, first.lastSuccessAt);
    assert.ok(failed?.lastFailureAt && failed.lastFailureAt > first.lastRunAt);
    assert.equal(failed.lastRunAt, failed.lastFailureAt);
    assert.deepEqual(failed.lastFailureCauses, ['recipient_missing', 'resend_rejected']);

    await record(scheduled(MK_TENANT_ID), []);
    const again = await runOf(MK_TENANT_ID);
    assert.ok(again?.lastSuccessAt && again.lastSuccessAt > failed.lastFailureAt);
    assert.equal(again.lastFailureAt, failed.lastFailureAt);

    // One row per tenant and job; another tenant neither sees nor changes it.
    assert.equal(await runOf(KS_TENANT_ID), undefined);
    await record(scheduled(KS_TENANT_ID), ['TypeError']);
    assert.deepEqual(await runOf(MK_TENANT_ID), again);
    assert.equal((await runOf(KS_TENANT_ID))?.lastSuccessAt, null);
    const rows = await adminDb
      .select({ tenantId: tenantSettings.tenantId })
      .from(tenantSettings)
      .where(eq(tenantSettings.category, CATEGORY));
    assert.deepEqual(
      rows.map(row => row.tenantId).sort((a, b) => a.localeCompare(b)),
      [KS_TENANT_ID, MK_TENANT_ID]
    );

    // Only scheduled work writes; an unreadable row is an error, never "no run".
    await assert.rejects(record(admin(MK_TENANT_ID), []), /scheduled work/i);
    await adminDb
      .update(tenantSettings)
      .set({ value: { lastRunAt: 'yesterday' } })
      .where(eq(tenantSettings.category, CATEGORY));
    await assert.rejects(read(admin(MK_TENANT_ID)), /Malformed scheduled job run/);
  } finally {
    await adminDb.delete(tenantSettings).where(eq(tenantSettings.category, CATEGORY));
    await revokeTable?.();
    await revokeColumns?.();
    await session.close();
  }
});
