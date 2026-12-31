// @vitest-environment node

import { forEachInOrder } from '@/lib/in-order';
import { expect, it, vi } from 'vitest';

import {
  mintPaymentPortTestIngress,
  runtimeRole,
} from '../../../../../packages/database/test/exchange-rates.fixture';
import {
  addCase,
  addUser,
  auditRows,
  KS,
  MK,
  sessionOf,
  withTriggerDatabase,
  type Admin,
} from './__tests__/seed.test-support';
import { proveWrappedRefusals } from './__tests__/wrapped-refusals.test-support';
import { sentry as mocks } from './__tests__/sentry.test-support';

vi.mock('@sentry/nextjs', async () => ({
  ...(await import('./__tests__/sentry.test-support')).sentry,
  setUser: vi.fn(),
  setTag: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: vi.fn() }));
vi.mock('@interdomestik/domain-privacy/acceptance', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-privacy/acceptance')>()),
  readOwnAcceptanceState: () => Promise.resolve({ accepted: true }),
}));
vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimitForAction: () => Promise.resolve({ limited: false }),
}));

const byText = (a: string, b: string) => a.localeCompare(b);
const DAY_MS = 86_400_000;
const alertsOf = (trigger: string) =>
  mocks.captureMessage.mock.calls.filter(([message]) => message === `pilot_trigger.${trigger}`);

async function seedCases(admin: Admin) {
  await addUser(admin, 'staff-mk', MK, 'staff');
  await addUser(admin, 'staff-ks', KS, 'staff');
  await addUser(admin, 'owner-mk', MK, 'member');
  await addUser(admin, 'owner-ks', KS, 'member');
  await addCase(admin, { id: 'case-mk', tenantId: MK, memberId: 'owner-mk', staffId: 'staff-mk' });
  await addCase(admin, { id: 'case-mk-other', tenantId: MK, memberId: 'owner-mk' });
  await addCase(admin, { id: 'case-ks', tenantId: KS, memberId: 'owner-ks' });
  await addCase(admin, { id: 'case-ks-second', tenantId: KS, memberId: 'owner-ks' });
  await addCase(admin, {
    id: 'case-granted',
    tenantId: KS,
    memberId: 'owner-ks',
    accessTenantId: MK,
  });
  await admin`insert into claim_documents (id, tenant_id, claim_id, name, file_path, file_type, file_size, uploaded_by)
    values ('document-ks', ${KS}, 'case-ks', 'synthetic.pdf', 'synthetic/document-ks', 'application/pdf', 1, 'owner-ks')`;
}

async function proveOpeningRecord(admin: Admin) {
  const { recordCaseOpened } = await import('@/lib/case-open-record');
  const { listTenantAuditLog } = await import('@/features/admin/audit-log/server/list-audit-log');
  const { withTenantAuthority } = await import('@interdomestik/database/tenant-authority-context');
  const staff = sessionOf('staff-mk', MK, 'staff');
  await recordCaseOpened(staff, { claimId: 'case-mk', surface: 'staff' });
  await recordCaseOpened(staff, { claimId: 'case-mk', surface: 'staff' });
  await recordCaseOpened(staff, { claimId: 'case-mk-other', surface: 'staff' });

  // Who, which case, when and the page: nothing else is stored.
  const rows = await auditRows(admin, 'case.opened');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toEqual({
    id: expect.any(String),
    tenant_id: MK,
    actor_id: 'staff-mk',
    action: 'case.opened',
    entity_type: 'claim',
    entity_id: 'case-mk',
    metadata: { surface: 'staff' },
  });

  // The tenant's own office lead reads it in the audit viewer; another tenant's reads nothing.
  const read = (tenantId: string) =>
    withTenantAuthority(sessionOf('admin', tenantId, 'tenant_admin'), tx =>
      listTenantAuditLog(tx, { limit: 50, action: 'case.opened' })
    );
  expect((await read(MK)).items.map(item => item.entityId ?? '').sort(byText)).toEqual([
    'case-mk',
    'case-mk',
    'case-mk-other',
  ]);
  expect((await read(KS)).items).toEqual([]);

  // Append only for the application, and no opening without its record.
  const changed = withTenantAuthority(staff, tx => tx.execute('delete from audit_log where true'));
  await expect(changed).rejects.toMatchObject({ cause: { code: '42501' } });
  await admin.unsafe(`revoke insert on audit_log from ${runtimeRole}`);
  await expect(recordCaseOpened(staff, { claimId: 'case-mk', surface: 'staff' })).rejects.toThrow(
    'The case opening could not be recorded'
  );
  await admin.unsafe(`grant insert on audit_log to ${runtimeRole}`);
  expect(await auditRows(admin, 'case.opened')).toHaveLength(3);
}

async function proveCaseAccessAlert(admin: Admin) {
  const { recordCaseOpenRefused } = await import('@/lib/case-open-record');
  const { runCaseAccessAlert, runCaseAccessWeeklyReview } = await import('./index');
  const ingress = mintPaymentPortTestIngress('cron');

  // Without cause: the own tenant's case, a case granted to the tenant, and a mistyped address.
  const staff = sessionOf('staff-mk', MK, 'staff');
  await forEachInOrder(['case-mk', 'case-granted', 'case-nowhere', 'not an id'], id =>
    recordCaseOpenRefused(staff, id)
  );
  const quiet = await runCaseAccessAlert(ingress);
  expect(quiet).toMatchObject({ ok: true, failed: [] });
  expect(quiet.tenants.find(row => row.tenantId === MK)).toEqual({
    tenantId: MK,
    refused: 4,
    crossTenant: 0,
    raised: 0,
  });
  expect(mocks.captureMessage).not.toHaveBeenCalled();
  expect(await auditRows(admin, 'pilot_trigger.case_access_across_tenants')).toEqual([]);

  // With cause: another tenant's case, and another tenant's document.
  await recordCaseOpenRefused(staff, 'case-ks');
  await admin`insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id)
    values ('refused-document', ${MK}, 'staff-mk', 'staff', 'document.forbidden', 'claim_document', 'document-ks')`;
  const raised = await runCaseAccessAlert(ingress);
  expect(raised.tenants.filter(row => row.crossTenant > 0)).toEqual([
    { tenantId: MK, refused: 6, crossTenant: 2, raised: 2 },
  ]);
  const rows = await auditRows(admin, 'pilot_trigger.case_access_across_tenants');
  expect(rows.map(row => [row.tenant_id, row.actor_id, row.entity_type, row.entity_id])).toEqual([
    [MK, 'staff-mk', 'claim', 'case-ks'],
    [MK, 'staff-mk', 'document', 'document-ks'],
  ]);
  expect(JSON.stringify(rows)).not.toContain(KS);
  expect(alertsOf('case_access_across_tenants')).toHaveLength(1);
  expect(JSON.stringify(mocks.captureMessage.mock.calls)).not.toMatch(/staff-mk|case-ks/u);

  // The next run meets the same rows: no second alert.
  const repeated = await runCaseAccessAlert(ingress);
  expect(repeated.tenants.find(row => row.tenantId === MK)).toMatchObject({ raised: 0 });
  expect(alertsOf('case_access_across_tenants')).toHaveLength(1);

  // The review of the week, run in the week after.
  const nextWeek = new Date(Date.now() + 7 * DAY_MS);
  const review = await runCaseAccessWeeklyReview(ingress, nextWeek);
  await runCaseAccessWeeklyReview(ingress, nextWeek);
  expect(review.ok).toBe(true);
  expect(review.tenants.find(row => row.tenantId === MK)).toEqual({
    tenantId: MK,
    openings: 3,
    refusals: 6,
    people: 1,
    crossTenant: 2,
  });
  const stored = await auditRows(admin, 'case_access.weekly_review');
  const own = stored.filter(row => row.tenant_id === MK);
  expect(own).toHaveLength(1);
  expect(own[0]).toMatchObject({ actor_id: null, entity_id: review.week });
  expect(own[0]?.metadata).toEqual({
    openings: 3,
    refusals: 6,
    unknownRefusals: 1,
    people: [
      {
        actorId: 'staff-mk',
        actorRole: 'staff',
        openings: 3,
        cases: 2,
        casesNotAssigned: 1,
        refusals: 6,
        unknownRefusals: 1,
      },
    ],
  });
  expect(stored.find(row => row.tenant_id === KS)?.metadata).toEqual({
    openings: 0,
    refusals: 0,
    unknownRefusals: 0,
    people: [],
  });
}

// Noise must not switch the alert off: more refusals than one run reads are judged as far as they
// were read, and the overflow raises an alert of its own.
async function proveRefusalLimits(admin: Admin) {
  const { listScheduledTenantWork } = await import('@interdomestik/database');
  const { alertCrossTenantAccess } = await import('./case-access');
  const tenants = await listScheduledTenantWork(mintPaymentPortTestIngress('cron'));
  // Later than every refusal before, half of it in one and the same microsecond.
  const from = new Date(Date.now() + 2 * DAY_MS);
  const window = { from, to: new Date(from.getTime() + DAY_MS) };
  const refuse = (first: number, last: number, target: string | null) => admin`
    insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id, metadata, created_at)
    select 'noise-' || n, ${MK}, 'staff-mk', 'staff', 'action.refused', 'server_action', 'case.open',
      jsonb_build_object('code', 'NOT_FOUND', 'subject',
        jsonb_build_object('type', 'claim', 'id', coalesce(${target}::text, 'nowhere-' || n))),
      ${from.toISOString()}::timestamp + (n / 5) * interval '1 microsecond'
    from generate_series(${first}::int, ${last}::int) as n`;
  await refuse(100, 100, 'case-ks');
  await refuse(101, 111, null);

  // Twelve refusals in pages of five: every one is read, the oldest too.
  mocks.captureMessage.mockClear();
  const paged = await alertCrossTenantAccess(tenants, window, { page: 5, ceiling: 12 });
  expect(paged).toMatchObject({ ok: true, overLimit: [] });
  expect(paged.tenants.find(row => row.tenantId === MK)).toEqual({
    tenantId: MK,
    refused: 12,
    crossTenant: 1,
    raised: 1,
  });

  // One more than the ceiling, and a new crossing among the newest.
  await refuse(112, 113, 'case-ks-second');
  mocks.captureMessage.mockClear();
  const over = await alertCrossTenantAccess(tenants, window, { page: 5, ceiling: 12 });
  expect(over).toMatchObject({ ok: false, failed: [], overLimit: [MK] });
  // Two tries on one case by one person on one day are one finding.
  expect(over.tenants.find(row => row.tenantId === MK)).toEqual({
    tenantId: MK,
    refused: 12,
    crossTenant: 2,
    raised: 1,
  });
  expect(alertsOf('case_refusals_over_limit')).toEqual([
    [
      expect.any(String),
      expect.objectContaining({ tags: expect.objectContaining({ tenantId: MK }) }),
    ],
  ]);
  expect(await auditRows(admin, 'pilot_trigger.case_refusals_over_limit')).toMatchObject([
    { tenant_id: MK, actor_id: null, entity_type: 'tenant', entity_id: MK },
  ]);
}

it(
  'records openings and fires trigger (a) on a crossing only, under the runtime role',
  { skip: process.env.REQUIRE_RLS_INTEGRATION !== '1', timeout: 120_000 },
  () =>
    withTriggerDatabase(async admin => {
      await seedCases(admin);
      await proveOpeningRecord(admin);
      await proveCaseAccessAlert(admin);
      await proveWrappedRefusals(admin);
      await proveRefusalLimits(admin);
    })
);
