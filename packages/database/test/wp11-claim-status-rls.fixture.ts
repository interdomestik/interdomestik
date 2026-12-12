import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { TestContext } from 'node:test';

import { eq, inArray, sql } from 'drizzle-orm';

import { claimLifecycleFieldsForStatus } from '../src/claim-lifecycle';
import type { ClaimStatus } from '../src/constants';
import { assertDisposableUrl } from '../src/disposable-client';
import {
  auditLog,
  claimEscalationAgreements,
  claimRecoveryNoFeeEvidence,
  claimResponseRequests,
  claims,
  claimStageHistory,
  domainEvents,
  notificationDeliveries,
  notifications,
  serviceUsage,
  user,
} from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import { runSequentially } from './in-order';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';
import { KS_TENANT_ID, openS8RestrictedSession } from './s8-claim-restricted-rls.fixture';

type Session = NonNullable<Awaited<ReturnType<typeof openS8RestrictedSession>>>;
export type StatusTestTransaction = Parameters<Session['adminDb']['transaction']>[0] extends (
  tx: infer Tx
) => Promise<unknown>
  ? Tx
  : never;

export async function withStatusFixture(
  t: TestContext,
  run: (fixture: StatusFixture) => Promise<void>
) {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) assertDisposableUrl(databaseUrl);
  const session = await openS8RestrictedSession(t, {
    DB_MAX_CONNECTIONS: process.env.DB_MAX_CONNECTIONS ?? '1',
  });
  if (!session) return;
  const fixture = createStatusFixture(session);
  const { adminDb } = session;
  const role = quoteIdentifier(TEST_DB_ROLE);
  let revokeColumns: (() => Promise<void>) | undefined;
  let revokeFlags: (() => Promise<void>) | undefined;
  try {
    // Existing table grants exercise the read, write and lock operations used by the command.
    const existing = [
      'grant select on "user", subscriptions, membership_plans, sponsor_terms, sponsor_roster_entries, sponsor_handover_intents, sponsor_term_revisions, sponsor_revision_decisions, claim_escalation_agreements, claim_recovery_no_fee_evidence, claim_transition_evidence, user_notification_preferences, push_subscriptions, tenants, service_usage, domain_events',
      'grant insert on claim_stage_history, domain_events, audit_log, notifications, service_usage, claim_escalation_agreements',
      'grant update on claim_escalation_agreements',
    ];
    // WP-11 leaves DELETE ungranted, and limits the request table's UPDATE to answer columns.
    const added = [
      'grant select, insert, update on notification_deliveries',
      'grant select, insert on claim_response_requests',
    ];
    await runSequentially([...existing, ...added], async grant => {
      await adminDb.execute(sql.raw(`${grant} to ${role}`));
    });
    // Column grants are revoked again below: the `test:rls` suites share this role.
    // The inbox writer flags the rows it creates; flags are never updated or deleted. Revoked
    // again below, like the column grants.
    revokeFlags = await grantTablePrivileges(adminDb, [
      ['select, insert', 'notification_preview_restrictions'],
    ]);
    revokeColumns = await grantColumnPrivileges(adminDb, [
      ['select', 'notifications', ['id']],
      ...[
        'user',
        'subscriptions',
        'membership_plans',
        'sponsor_terms',
        'sponsor_roster_entries',
        'claim_recovery_no_fee_evidence',
        'claim_transition_evidence',
      ].map(table => ['update', table, ['id']] as const),
      [
        'update',
        'claim_response_requests',
        ['answered_at', 'answered_by', 'answer_kind', 'answer_message_id'],
      ],
    ]);
    await adminDb.update(user).set({ role: 'branch_manager' }).where(eq(user.id, fixture.ownerId));
    await adminDb.update(user).set({ role: 'tenant_admin' }).where(eq(user.id, fixture.adminId));
    await adminDb.insert(user).values(
      [fixture.staffId, fixture.peerStaffId].map(id => ({
        id,
        tenantId: KS_TENANT_ID,
        name: 'WP-11 staff test',
        email: `${id}@example.test`,
        emailVerified: false,
        role: 'staff',
        createdAt: new Date(),
        updatedAt: new Date(),
      }))
    );
    await run(fixture);
  } finally {
    try {
      await fixture.cleanup();
    } finally {
      try {
        await revokeColumns?.();
      } finally {
        try {
          await revokeFlags?.();
        } finally {
          await session.close();
        }
      }
    }
  }
}

function createStatusFixture({ adminDb, dbRls, fixture }: Session) {
  const ownerId = fixture.ks.userId;
  const adminId = fixture.mk.userId;
  const staffId = fixture.newId('status_staff');
  const peerStaffId = fixture.newId('status_peer');
  const claimIds: string[] = [];

  async function newClaim(status: ClaimStatus, staffId: string | null = null) {
    const claimId = fixture.newId('wp11_claim');
    claimIds.push(claimId);
    await adminDb.insert(claims).values({
      id: claimId,
      tenantId: KS_TENANT_ID,
      userId: ownerId,
      staffId,
      title: 'WP-11 contract claim',
      companyName: 'Test company',
      category: 'property',
      ...claimLifecycleFieldsForStatus(status),
    });
    await adminDb.insert(claimResponseRequests).values({
      id: fixture.newId('wp11_request'),
      tenantId: KS_TENANT_ID,
      claimId,
      kind: 'claim_submitted',
      requestedAt: new Date(),
    });
    return claimId;
  }

  async function cleanup() {
    await adminDb
      .delete(notificationDeliveries)
      .where(inArray(notificationDeliveries.claimId, claimIds));
    await adminDb.delete(notifications).where(eq(notifications.userId, ownerId));
    await adminDb
      .delete(claimResponseRequests)
      .where(inArray(claimResponseRequests.claimId, claimIds));
    await adminDb.delete(claimStageHistory).where(inArray(claimStageHistory.claimId, claimIds));
    await adminDb.delete(auditLog).where(inArray(auditLog.entityId, claimIds));
    await adminDb.delete(domainEvents).where(inArray(domainEvents.entityId, claimIds));
    await adminDb
      .delete(claimRecoveryNoFeeEvidence)
      .where(inArray(claimRecoveryNoFeeEvidence.claimId, claimIds));
    await adminDb
      .delete(claimEscalationAgreements)
      .where(inArray(claimEscalationAgreements.claimId, claimIds));
    await adminDb.delete(serviceUsage).where(eq(serviceUsage.userId, ownerId));
    await adminDb.delete(claims).where(inArray(claims.id, claimIds));
    await adminDb.delete(user).where(inArray(user.id, [staffId, peerStaffId]));
  }

  return {
    adminDb,
    dbRls,
    ownerId,
    adminId,
    staffId,
    peerStaffId,
    newId: fixture.newId,
    newClaim,
    cleanup,
  };
}

export type StatusFixture = ReturnType<typeof createStatusFixture>;

export async function assertVerificationEffects(
  { adminDb, ownerId }: StatusFixture,
  claimId: string,
  actor: { id: string; role: 'staff' | 'tenant_admin' }
) {
  const [[claim], history, events, audits, inbox, delivery] = await Promise.all([
    adminDb.select().from(claims).where(eq(claims.id, claimId)),
    adminDb.select().from(claimStageHistory).where(eq(claimStageHistory.claimId, claimId)),
    adminDb.select().from(domainEvents).where(eq(domainEvents.entityId, claimId)),
    adminDb.select().from(auditLog).where(eq(auditLog.entityId, claimId)),
    adminDb
      .select({ userId: notifications.userId, type: notifications.type })
      .from(notifications)
      .where(eq(notifications.actionUrl, `/member/claims/${claimId}`)),
    adminDb
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.claimId, claimId)),
  ]);
  assert.equal(claim.lifecycleVersion, 1);
  assert.equal(claim.caseLifecycleState, 'verification');
  assert.equal(history.length, 1);
  assert.equal(history[0].toStatus, 'verification');
  assert.equal(history[0].fromStatus, 'submitted');
  assert.equal(history[0].changedById, actor.id);
  assert.equal(history[0].changedByRole, actor.role);
  assert.equal(events.filter(event => event.eventName === 'claim.status_changed').length, 1);
  const statusAudits = audits.filter(audit => audit.action === 'claim.status_changed');
  assert.equal(statusAudits.length, 1);
  assert.equal(statusAudits[0].actorId, actor.id);
  assert.equal(statusAudits[0].actorRole, actor.role);
  assert.deepEqual(inbox, [{ userId: ownerId, type: 'claim_status_changed' }]);
  assert.equal(delivery.length, 1);
  assert.equal(delivery[0].recipientUserId, ownerId);
  assert.equal(delivery[0].kind, 'claim_status_changed');
  assert.equal(delivery[0].channel, 'email');
  assert.equal(delivery[0].state, 'queued');
  assert.deepEqual(delivery[0].facts, { fromStatus: 'submitted', toStatus: 'verification' });
}

const noop = () => {};

export function gate() {
  let open = noop;
  const promise = new Promise<void>(resolve => {
    open = resolve;
  });
  return { open, promise };
}

// Both application leases may be occupied. Observe from the holder itself, including
// second-order waits, and refresh the activity snapshot as new backends arrive.
export async function waitForClaimLock(
  tx: StatusTestTransaction,
  holderPid: number,
  signal: AbortSignal,
  pending: Promise<unknown>,
  earlyFinish: string
) {
  const stop = new AbortController();
  const active = AbortSignal.any([signal, stop.signal]);
  const deadline = sleep(4000, undefined, { signal: active }).then(() =>
    assert.fail('Expected a second connection to wait on the status lock')
  );
  async function poll(): Promise<number> {
    active.throwIfAborted();
    await tx.execute(sql`select pg_stat_clear_snapshot()`);
    active.throwIfAborted();
    const [waiter] = await tx.execute<{ pid: number }>(sql`
      select pid from pg_stat_activity
      where datname = current_database() and ${holderPid} = any(pg_blocking_pids(pid))
      limit 1
    `);
    if (waiter) return waiter.pid;
    await sleep(20, undefined, { signal: active });
    return poll();
  }
  try {
    return await Promise.race([poll(), deadline, pending.then(() => assert.fail(earlyFinish))]);
  } finally {
    stop.abort();
  }
}

export async function whileClaimWriterHoldsLock<T>(
  fixture: StatusFixture,
  signal: AbortSignal,
  prepare: Parameters<StatusFixture['adminDb']['transaction']>[0],
  compete: () => Promise<T>,
  whileWaiting?: (waiterPid: number, tx: StatusTestTransaction) => Promise<void>
): Promise<T> {
  let competitor: Promise<T> | undefined;
  try {
    await fixture.adminDb.transaction(async tx => {
      const [backend] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      await prepare(tx);
      await tx.execute(sql`set local statement_timeout = '4s'`);
      competitor = compete();
      const waiterPid = await waitForClaimLock(
        tx,
        backend.pid,
        signal,
        competitor,
        'The command finished instead of waiting on the lock'
      );
      await whileWaiting?.(waiterPid, tx);
    });
    assert.ok(competitor);
    return await competitor;
  } finally {
    if (competitor) await Promise.allSettled([competitor]);
  }
}
