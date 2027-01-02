import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import { runSequentially } from './in-order';
import { insertFixtureLeadSale } from './linked-cash-sale.fixture';
import { proveCashOutcomeAudits } from './wp11-cash-audit.proof';
import { foreign, home } from './wp11-delivery-outcomes-hold.proof';
import { restricted } from './wp11-notification-deliveries-rls.fixture';
import { withOutcomeRuntime } from './wp11-outcome-runtime.proof';

const actorId = 'wp11-cash-staff';
const agentId = 'wp11-cash-agent';
const branchId = 'wp11-cash-branch';
const otherBranch = 'wp11-cash-other-branch';
const leadId = 'wp11-cash-lead';
const attemptId = 'wp11-cash-attempt';
const version = '2026-01-02 00:00:00.123456';
const copy = { title: 'Test notice', content: 'Check the payment' };
const catalogue = { de: copy, en: copy, mk: copy, sq: copy, sr: copy };

async function seedCash(admin: Sql) {
  await admin`insert into branches (id, tenant_id, name, slug)
    values (${branchId}, ${home}, 'Cash branch', 'cash-branch'),
      (${otherBranch}, ${home}, 'Other branch', 'cash-other-branch')`;
  await admin`insert into "user" (id, tenant_id, branch_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
    values (${actorId}, ${home}, ${branchId}, 'Test staff', 'cash-staff@example.test', true, 'staff', now(), now()),
      (${agentId}, ${home}, ${branchId}, 'Test agent', 'cash-agent@example.test', true, 'agent', now(), now())`;
  await admin`insert into member_leads
    (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone, status,
      consent_notice_version, consent_captured_at, capture_channel, updated_at)
    values (${leadId}, ${home}, ${branchId}, ${agentId}, 'Test', 'Lead', 'cash-lead@example.test',
      '000', 'payment_pending', 'fixture-v1', now(), 'public_form', now())`;
  const { saleId, amount, currency } = await insertFixtureLeadSale(admin, leadId);
  await admin`insert into lead_payment_attempts
    (id, tenant_id, lead_id, sale_id, method, status, amount, currency, updated_at)
    values (${attemptId}, ${home}, ${leadId}, ${saleId}, 'cash', 'pending',
      ${amount}, ${currency}, ${version}::timestamp)`;
}

function cashSnapshot(admin: Sql) {
  return restricted(admin, home, async tx => {
    const [snapshot] = await tx`select
      (select status from lead_payment_attempts where id = ${attemptId}) as status,
      (select count(*)::int from audit_log where entity_id = ${attemptId}) as receipts,
      (select count(*)::int from notifications where user_id = ${agentId}) as notices,
      (select count(*)::int from notification_delivery_outcomes
        where kind in ('cash_needs_info', 'cash_rejected')) as outcomes`;
    return { ...snapshot };
  });
}

export async function proveCashMail(admin: Sql) {
  await seedCash(admin);
  const { decideCash, readPaymentMailbox } = await import('../../domain-leads/src/cash-decision');
  const { authorizeDeliveryOutcome, finishDeliveryOutcome, projectDeliveryOutcomes } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const { verifyCashSchema } =
    await import('../../../apps/web/src/features/admin/verification/server/schemas');
  const actor = { purpose: 'session', userId: actorId, role: 'staff', branchId } as const;
  const authority = mintTestTenantAuthority(home, actor);
  const input = {
    attemptId,
    observedVersion: version,
    decision: 'needs_info',
    key: randomUUID(),
    note: 'Clarify',
  } as const;
  const pending = { status: 'pending', receipts: 0, notices: 0, outcomes: 0 };
  await runSequentially(
    [
      [mintTestTenantAuthority(home, { ...actor, branchId: otherBranch }), 'NOT_FOUND'],
      [mintTestTenantAuthority(foreign, actor), 'NOT_FOUND'],
      [mintTestTenantAuthority(home, { ...actor, role: 'agent' }), 'FORBIDDEN'],
    ] as const,
    ([grant, code]) => assert.rejects(decideCash(grant, input, catalogue), { code })
  );
  assert.equal(verifyCashSchema.safeParse({ ...input, recipientId: actorId }).success, false);
  assert.deepEqual(await cashSnapshot(admin), pending);

  // Fault injection applies only in the disposable fixture. The app executes the real reservation.
  await admin`alter table notification_delivery_outcomes add constraint wp11_cash_proof
    check (kind <> 'cash_needs_info') not valid`;
  try {
    await assert.rejects(decideCash(authority, input, catalogue), (error: Error) => {
      const cause = error.cause;
      return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === '23514' &&
        'constraint_name' in cause &&
        cause.constraint_name === 'wp11_cash_proof'
      );
    });
    assert.deepEqual(await cashSnapshot(admin), pending);
  } finally {
    await admin`alter table notification_delivery_outcomes drop constraint wp11_cash_proof`;
  }

  const fresh = await decideCash(authority, input, catalogue);
  const reservation = fresh.email;
  assert.ok(reservation);
  const replay = await decideCash(authority, input, catalogue);
  assert.equal(replay.email, undefined);
  assert.equal(replay.mailOutcome?.id, reservation.id);
  assert.deepEqual(await cashSnapshot(admin), {
    status: 'needs_info',
    receipts: 1,
    notices: 1,
    outcomes: 1,
  });
  const lease = await withOutcomeRuntime(
    home,
    async tx => {
      const injected = { ...reservation, agentId: actorId };
      assert.deepEqual(await readPaymentMailbox(tx, authority, injected, catalogue), {
        cause: 'recipient_ineligible',
      });
      const target = await readPaymentMailbox(tx, authority, reservation, catalogue);
      assert.equal('email' in target && target.email, 'cash-agent@example.test');
      return authorizeDeliveryOutcome(tx, reservation, 'infinity');
    },
    authority
  );
  assert.ok(lease);
  await withOutcomeRuntime(
    home,
    async tx => {
      assert.equal(await authorizeDeliveryOutcome(tx, reservation, 'infinity'), undefined);
      assert.equal(
        (
          await finishDeliveryOutcome(
            tx,
            lease.id,
            {
              state: 'unconfirmed',
              causeCode: 'acceptance_unknown',
            },
            lease.leaseToken
          )
        )?.state,
        'unconfirmed'
      );
    },
    authority
  );

  const rejection = await decideCash(
    authority,
    {
      attemptId,
      observedVersion: fresh.observedVersion,
      decision: 'reject',
      note: 'Declined',
    },
    catalogue
  );
  assert.ok(rejection.email);
  const rejectionId = rejection.email.id;
  assert.notEqual(rejectionId, reservation.id);
  await withOutcomeRuntime(
    home,
    async tx => {
      assert.equal(
        (
          await finishDeliveryOutcome(tx, rejectionId, {
            state: 'failed',
            causeCode: 'preparation_failed',
          })
        )?.state,
        'failed'
      );
      const failed = await projectDeliveryOutcomes(tx, { limit: 25, status: 'failed' });
      const unknown = await projectDeliveryOutcomes(tx, { limit: 25, status: 'unconfirmed' });
      assertCashRow(failed, rejectionId, 'cash_rejected', 'preparation_failed');
      assertCashRow(unknown, reservation.id, 'cash_needs_info', 'acceptance_unknown');
    },
    authority
  );
  await proveCashOutcomeAudits(admin, authority);
}

function assertCashRow(
  rows: readonly { id: string; kind: string; cause: string; redrive: boolean }[],
  id: string,
  kind: string,
  cause: string
) {
  const row = rows.find(item => item.id === id);
  assert.ok(row);
  assert.deepEqual(
    { kind: row.kind, cause: row.cause, redrive: row.redrive },
    { kind, cause, redrive: false }
  );
}
