import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import type { TenantAuthority } from '../src/tenant-authority';
import { runSequentially } from './in-order';
import { foreign, home } from './wp11-delivery-outcomes-hold.proof';
import { restricted } from './wp11-notification-deliveries-rls.fixture';
import { withOutcomeRuntime } from './wp11-outcome-runtime.proof';

const auditableEnds = [
  ['cash_needs_info', true, { state: 'failed', causeCode: 'provider_refused' }],
  ['cash_needs_info', true, { state: 'unconfirmed', causeCode: 'acceptance_unknown' }],
  ['cash_rejected', false, { state: 'skipped', causeCode: 'recipient_ineligible' }],
  ['cash_rejected', false, { state: 'failed', causeCode: 'preparation_failed' }],
] as const;

type Kind = (typeof auditableEnds)[number][0];

function readAudits(admin: Sql, tenant: string, id: string) {
  return restricted(
    admin,
    tenant,
    tx => tx`select action, entity_type, entity_id, actor_id,
    actor_role, metadata from public.audit_log where entity_id = ${id}`
  );
}

async function reserveCashOutcome(authority: TenantAuthority, kind: Kind, dispatch: boolean) {
  const { authorizeDeliveryOutcome, reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const id = randomUUID();
  const reservation = await withOutcomeRuntime(
    home,
    tx => reserveDeliveryOutcome(tx, { id, kind, channel: 'email' }),
    authority
  );
  assert.ok(reservation.inserted);
  if (!dispatch) return { id };
  const lease = await withOutcomeRuntime(
    home,
    tx => authorizeDeliveryOutcome(tx, reservation.reservation, 'infinity'),
    authority
  );
  assert.ok(lease);
  return { id, leaseToken: lease.leaseToken };
}

async function assertOneAudit(
  admin: Sql,
  id: string,
  kind: Kind,
  finish: { state: string; causeCode: string }
) {
  const rows = await readAudits(admin, home, id);
  assert.deepEqual(
    rows.map(row => ({ ...row })),
    [
      {
        action: 'notification.delivery_failed',
        entity_type: 'notification_delivery',
        entity_id: id,
        actor_id: null,
        actor_role: null,
        metadata: { kind, channel: 'email', state: finish.state, code: finish.causeCode },
      },
    ]
  );
  assert.equal((await readAudits(admin, foreign, id)).length, 0);
}

async function proveRefusedAudit(admin: Sql, authority: TenantAuthority) {
  const { finishDeliveryOutcome, readDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const { id } = await reserveCashOutcome(authority, 'cash_rejected', false);
  const finish = { state: 'failed', causeCode: 'preparation_failed' } as const;
  // Refuse only the audit insert in this disposable database, leaving outcome writes admitted.
  await admin`create policy wp11_test_refuse_outcome_audit on public.audit_log
    as restrictive for insert to interdomestik_runtime_rls
    with check (not (entity_type = 'notification_delivery' and metadata @> '{"kind":"cash_rejected"}'))`;
  try {
    await assert.rejects(
      withOutcomeRuntime(home, tx => finishDeliveryOutcome(tx, id, finish), authority),
      (error: Error) => {
        const cause = error.cause;
        return cause instanceof Error && 'code' in cause && cause.code === '42501';
      }
    );
    const stored = await withOutcomeRuntime(home, tx => readDeliveryOutcome(tx, id), authority);
    assert.equal(stored?.state, 'reserved');
    assert.equal(stored?.causeCode, null);
    assert.equal((await readAudits(admin, home, id)).length, 0);
  } finally {
    await admin`drop policy wp11_test_refuse_outcome_audit on public.audit_log`;
  }
  const { finishCashMailOutcome } = await import('../../domain-leads/src/cash-decision');
  assert.deepEqual(await finishCashMailOutcome(authority, id, finish), { kind: 'confirmed' });
  await assertOneAudit(admin, id, 'cash_rejected', finish);
}

async function proveClockEnds(admin: Sql, authority: TenantAuthority) {
  const { projectDeliveryOutcomes, readDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const { finishCashMailOutcome } = await import('../../domain-leads/src/cash-decision');
  const kind = 'cash_rejected';
  const clockEnds = [
    ['reserved', false, { state: 'failed', causeCode: 'schedule_expired' }],
    ['dispatching', true, { state: 'unconfirmed', causeCode: 'finish_missing' }],
  ] as const;
  await runSequentially(clockEnds, async ([prior, dispatch, finish]) => {
    const { id } = await reserveCashOutcome(authority, kind, dispatch);
    // Advance only the fixture's age so both windows have elapsed while preserving their shape.
    await admin.begin(async tx => {
      await tx`set local session_replication_role = replica`;
      await tx`update public.notification_delivery_outcomes
        set created_at = created_at - interval '7 minutes',
          updated_at = updated_at - interval '7 minutes',
          lease_until = lease_until - interval '7 minutes'
        where tenant_id = ${home} and id = ${id}`;
    });
    await withOutcomeRuntime(
      home,
      async tx => {
        assert.equal((await readDeliveryOutcome(tx, id))?.state, prior);
        const rows = await projectDeliveryOutcomes(tx, { status: 'unconfirmed', limit: 25 });
        assert.equal(rows.find(row => row.id === id)?.cause, 'finish_missing');
      },
      authority
    );
    assert.equal((await readAudits(admin, home, id)).length, 0);
    assert.deepEqual(await finishCashMailOutcome(authority, id, finish), { kind: 'confirmed' });
    await assertOneAudit(admin, id, kind, finish);
  });
}

export async function proveCashOutcomeAudits(admin: Sql, authority: TenantAuthority) {
  const { finishCashMailOutcome } = await import('../../domain-leads/src/cash-decision');
  await runSequentially(auditableEnds, async ([kind, dispatch, finish]) => {
    const { id, leaseToken } = await reserveCashOutcome(authority, kind, dispatch);
    const complete = () => finishCashMailOutcome(authority, id, finish, leaseToken);
    assert.deepEqual(await complete(), { kind: 'confirmed' });
    assert.deepEqual(await complete(), { kind: 'read-back', confirmed: true, finishFailed: false });
    await assertOneAudit(admin, id, kind, finish);
  });
  await proveRefusedAudit(admin, authority);
  await proveClockEnds(admin, authority);
}
