// @vitest-environment node

import { forEachInOrder } from '@/lib/in-order';
import { expect, it, vi } from 'vitest';

import { mintPaymentPortTestIngress } from '../../../../../packages/database/test/exchange-rates.fixture';
import {
  seedSponsorScope,
  START,
} from '../../../../../packages/database/test/sponsor-test-fixture';
import {
  addMembership,
  addUser,
  auditRows,
  KS,
  MK,
  sessionOf,
  setNewSales,
  withTriggerDatabase,
  type Admin,
} from './__tests__/seed.test-support';

const mocks = vi.hoisted(() => ({ captureMessage: vi.fn() }));
vi.mock('@sentry/nextjs', () => ({
  captureMessage: mocks.captureMessage,
  captureException: vi.fn(),
}));

const DAY_MS = 86_400_000;
const alertsOf = (trigger: string) =>
  mocks.captureMessage.mock.calls.filter(([message]) => message === `pilot_trigger.${trigger}`);

async function closeNewSales(expectedRevision: number) {
  const { changePilotSwitch } = await import('@interdomestik/database/pilot-switch');
  const { withTenantAuthority } = await import('@interdomestik/database/tenant-authority-context');
  const authority = sessionOf('admin-mk', MK, 'tenant_admin');
  const change = { key: 'new_sales', enabled: false, expectedRevision, reason: 'proof' } as const;
  const result = await withTenantAuthority(authority, tx =>
    changePilotSwitch(tx, authority, change)
  );
  expect(result).toMatchObject({ ok: true, switch: { state: 'closed' } });
}

async function proveEligibility(admin: Admin) {
  const { runEligibilityCheck } = await import('./index');
  const ingress = mintPaymentPortTestIngress('cron');
  await admin`insert into branches (id, tenant_id, name, slug) values ('branch-mk', ${MK}, 'Synthetic', 'branch-mk')`;
  await addUser(admin, 'admin-mk', MK, 'tenant_admin');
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
  await forEachInOrder(verified, membership => addMembership(admin, scope, membership));
  // The sales were made while sales were open; then the command closed them.
  await setNewSales(admin, MK, true, new Date());
  await closeNewSales(1);
  await admin`update lead_payment_attempts set created_at = now() - interval '3 hours'`;
  await admin`update audit_log set created_at = now() - interval '2 hours' where action = 'pilot_switch.changed'`;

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
  await forEachInOrder(faulty, membership => addMembership(admin, scope, membership));
  await admin`update lead_payment_attempts set created_at = now() - interval '3 hours'
    where id <> 'attempt-own-cash'`;
  await admin`update lead_payment_attempts set created_at = now() - interval '1 hour'
    where id = 'attempt-own-cash'`;
  // Saving "closed" again moves the time of the setting; the sale after the real closing stays found.
  await closeNewSales(2);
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
  await admin`update tenant_settings set value = '{"enabled": true, "revision": 4}'
    where tenant_id = ${MK} and category = 'pilot' and key = 'new_sales'`;
  expect((await runEligibilityCheck(ingress)).salesWhileClosed).toContainEqual({
    tenantId: MK,
    found: 'not_covered_sales_open',
  });
}

/** A tenant whose sales were never closed by the command: every sale counts, none is hidden. */
async function proveNeverOpened(admin: Admin) {
  const { runEligibilityCheck } = await import('./index');
  await admin`insert into branches (id, tenant_id, name, slug) values ('branch-ks', ${KS}, 'Synthetic', 'branch-ks')`;
  await addUser(admin, 'agent-ks', KS, 'agent');
  const scope = { tenantId: KS, agentId: 'agent-ks', branchId: 'branch-ks' };
  const payment = { method: 'card', transaction: 'txn_synthetic_ks' } as const;
  await addMembership(admin, scope, { name: 'never-opened', payment });
  await admin`update lead_payment_attempts set created_at = '2020-01-01' where id = 'attempt-never-opened'`;
  const report = await runEligibilityCheck(mintPaymentPortTestIngress('cron'));
  expect(report.salesWhileClosed).toContainEqual({ tenantId: KS, found: 1 });
}

async function proveCompanyCover(admin: Admin) {
  const { runEligibilityCheck } = await import('./index');
  const scope = await seedSponsorScope(admin, 'tenant_al');
  const entry = scope.sponsor_roster_entries;
  await admin`update sponsor_roster_entries set conflict_decision = 'accepted', conflict_decided_at = now(),
    starts_at = ${START} where id = ${entry}`;
  const during = new Date(new Date(START).getTime() + DAY_MS);
  const report = await runEligibilityCheck(mintPaymentPortTestIngress('cron'), during);
  expect(report.activations.find(row => row.tenantId === 'tenant_al')).toMatchObject({
    active: 1,
    unverified: 1,
  });
  const rows = await auditRows(admin, 'pilot_trigger.activation_without_payment');
  expect(rows.filter(row => row.tenant_id === 'tenant_al')).toMatchObject([
    {
      entity_type: 'sponsor_roster_entry',
      entity_id: entry,
      metadata: { kind: 'company', fault: 'company_payment_not_stored' },
    },
  ]);
}

it(
  'fires triggers (b) and (c) on seeded faults only, under the runtime role',
  { skip: process.env.REQUIRE_RLS_INTEGRATION !== '1', timeout: 120_000 },
  () =>
    withTriggerDatabase(async admin => {
      await proveEligibility(admin);
      await proveNeverOpened(admin);
      await proveCompanyCover(admin);
    })
);
