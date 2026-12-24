// @vitest-environment node

import { expect, it, vi } from 'vitest';

import {
  mintPaymentPortTestIngress,
  runtimeRole,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../../../packages/database/test/exchange-rates.fixture';
import { seedSponsorScope } from '../../../../../packages/database/test/sponsor-test-fixture';
import {
  addCase,
  addMembership,
  addUser,
  auditRows,
  grantTriggerAccess,
  KS,
  MK,
  sessionOf,
  setNewSales,
} from './__tests__/seed.test-support';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), captureMessage: vi.fn() }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@sentry/nextjs', () => ({
  captureMessage: mocks.captureMessage,
  captureException: vi.fn(),
}));

type Admin = PaymentPortDatabase['admin'];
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
  const staff = sessionOf('staff-mk', MK, 'staff').authority;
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
    withTenantAuthority(sessionOf('admin', tenantId, 'tenant_admin').authority, tx =>
      listTenantAuditLog(tx, { limit: 50, action: 'case.opened' })
    );
  expect((await read(MK)).items.map(item => item.entityId).sort()).toEqual([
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
  mocks.authorize.mockResolvedValue(sessionOf('staff-mk', MK, 'staff'));
  for (const id of ['case-mk', 'case-granted', 'case-nowhere', 'not an id']) {
    await recordCaseOpenRefused(id);
  }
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
  await recordCaseOpenRefused('case-ks');
  await admin`insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id)
    values ('refused-document', ${MK}, 'staff-mk', 'staff', 'document.not_found', 'claim_document', 'document-ks')`;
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
    people: [
      {
        actorId: 'staff-mk',
        actorRole: 'staff',
        openings: 3,
        cases: 2,
        casesNotAssigned: 1,
        refusals: 6,
      },
    ],
  });
  expect(stored.find(row => row.tenant_id === KS)?.metadata).toEqual({
    openings: 0,
    refusals: 0,
    people: [],
  });
}

async function proveEligibility(admin: Admin) {
  const { runEligibilityCheck } = await import('./index');
  const ingress = mintPaymentPortTestIngress('cron');
  await admin`insert into branches (id, tenant_id, name, slug) values ('branch-mk', ${MK}, 'Synthetic', 'branch-mk')`;
  await addUser(admin, 'agent-mk', MK, 'agent');
  await addUser(admin, 'verifier-mk', MK, 'branch_manager');
  const scope = { tenantId: MK, agentId: 'agent-mk', branchId: 'branch-mk' };
  const cash = { method: 'cash', recorder: 'agent-mk', verifier: 'verifier-mk' } as const;
  const verified = [
    { name: 'cash-good', payment: cash },
    { name: 'card-good', payment: { method: 'card' as const, transaction: 'txn_synthetic' } },
    { name: 'provider-good', provider: { subscriptionId: 'psub_synthetic', eventId: 'evt_1' } },
    { name: 'ended-unpaid', endsInDays: -1 },
  ];
  for (const membership of verified) await addMembership(admin, scope, membership);
  await setNewSales(admin, MK, false, new Date());

  // Without cause: verified payments, a membership that has ended, and sales before the closing.
  const quiet = await runEligibilityCheck(ingress);
  expect(quiet).toMatchObject({ ok: true, failed: [] });
  expect(quiet.activations.find(row => row.tenantId === MK)).toEqual({
    tenantId: MK,
    active: 3,
    unverified: 0,
    imported: 'not_readable',
  });
  expect(quiet.salesWhileClosed).toContainEqual({ tenantId: MK, found: 0 });
  expect(mocks.captureMessage).not.toHaveBeenCalled();

  // With cause: one membership for each fault, and a payment attempt after the closing.
  const faulty = [
    { name: 'no-payment' },
    { name: 'own-cash', payment: { ...cash, verifier: 'agent-mk' } },
    { name: 'no-recorder', payment: { method: 'cash' as const, verifier: 'verifier-mk' } },
    { name: 'old-payment', endsInDays: 700, payment: cash },
    { name: 'trial', status: 'trialing', payment: cash },
  ];
  for (const membership of faulty) await addMembership(admin, scope, membership);
  await admin`update lead_payment_attempts set created_at = now() + interval '5 minutes'
    where id = 'attempt-own-cash'`;
  const raised = await runEligibilityCheck(ingress);
  expect(raised.activations.find(row => row.tenantId === MK)).toMatchObject({
    active: 8,
    unverified: 5,
  });
  const rows = await auditRows(admin, 'pilot_trigger.activation_without_payment');
  expect(rows.map(row => [row.tenant_id, row.entity_id, row.metadata.fault])).toEqual([
    [MK, 'sub-no-payment', 'no_payment'],
    [MK, 'sub-no-recorder', 'recorder_unknown'],
    [MK, 'sub-old-payment', 'payment_of_another_period'],
    [MK, 'sub-own-cash', 'recorder_verified_own_cash'],
    [MK, 'sub-trial', 'trial'],
  ]);
  expect(raised.salesWhileClosed).toContainEqual({ tenantId: MK, found: 1 });
  expect(await auditRows(admin, 'pilot_trigger.sale_while_closed')).toMatchObject([
    { tenant_id: MK, entity_type: 'lead_payment_attempt', entity_id: 'attempt-own-cash' },
  ]);
  expect(alertsOf('activation_without_payment')).toHaveLength(1);
  expect(alertsOf('sale_while_closed')).toHaveLength(1);

  // The next day the alert repeats and the rows do not.
  await runEligibilityCheck(ingress);
  expect(alertsOf('activation_without_payment')).toHaveLength(2);
  expect(await auditRows(admin, 'pilot_trigger.activation_without_payment')).toHaveLength(5);

  // With sales open this check does not claim to cover trigger (b).
  await admin`update tenant_settings set value = ${admin.json({ enabled: true, revision: 2 })}
    where tenant_id = ${MK} and category = 'pilot' and key = 'new_sales'`;
  expect((await runEligibilityCheck(ingress)).salesWhileClosed).toContainEqual({
    tenantId: MK,
    found: 'not_covered_sales_open',
  });
}

async function proveCompanyCover(admin: Admin) {
  const { runEligibilityCheck } = await import('./index');
  const scope = await seedSponsorScope(admin, 'tenant_al');
  const [term] =
    await admin`select term_start from sponsor_terms where tenant_id = 'tenant_al' limit 1`;
  const during = new Date(new Date(String(term?.term_start)).getTime() + DAY_MS);
  const report = await runEligibilityCheck(mintPaymentPortTestIngress('cron'), during);
  expect(report.activations.find(row => row.tenantId === 'tenant_al')).toMatchObject({
    active: 1,
    unverified: 1,
  });
  const rows = await auditRows(admin, 'pilot_trigger.activation_without_payment');
  expect(rows.filter(row => row.tenant_id === 'tenant_al')).toMatchObject([
    {
      entity_type: 'sponsor_roster_entry',
      entity_id: scope.sponsor_roster_entries,
      metadata: { kind: 'company', fault: 'company_payment_not_stored' },
    },
  ]);
}

it(
  'fires each suspension trigger on a seeded case and stays quiet without cause, under the runtime role',
  { skip: process.env.REQUIRE_RLS_INTEGRATION !== '1', timeout: 120_000 },
  async () => {
    const adminUrl = process.env.E2E_DATABASE_URL;
    if (!adminUrl) throw new Error('E2E_DATABASE_URL is required for the pilot trigger proof');
    vi.stubEnv('DATABASE_URL', adminUrl);
    try {
      await withPaymentPortDatabase(
        async ({ admin }) => {
          await grantTriggerAccess(admin);
          await seedCases(admin);
          await proveOpeningRecord(admin);
          await proveCaseAccessAlert(admin);
          mocks.captureMessage.mockClear();
          await proveEligibility(admin);
          await proveCompanyCover(admin);
        },
        undefined,
        1
      );
    } finally {
      vi.unstubAllEnvs();
    }
  }
);
