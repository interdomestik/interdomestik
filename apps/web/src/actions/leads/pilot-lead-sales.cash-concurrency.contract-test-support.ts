import { leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import {
  cleanupPilotSalesTenants,
  type openPilotSalesContract,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import {
  paymentAttemptState,
  seedLead,
  seedPaymentAttempt,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';

// The waiter must acquire the same attempt only after the first writer rolls back
// its actual receipt, inbox row and restriction. Fault only the first completed insert.
const firstWriter = vi.hoisted(() => ({ abort: false, rolledBack: false }));
vi.mock('@interdomestik/domain-communications/payment-notice', async original => {
  const real =
    await original<typeof import('@interdomestik/domain-communications/payment-notice')>();
  const enqueuePaymentNotice: typeof real.enqueuePaymentNotice = async (tx, row, copy) => {
    const id = await real.enqueuePaymentNotice(tx, row, copy);
    if (firstWriter.abort) {
      firstWriter.abort = false;
      firstWriter.rolledBack = true;
      throw new Error('cash overlap fault after inbox insert');
    }
    return id;
  };
  return { ...real, enqueuePaymentNotice };
});

type AdminDb = Awaited<ReturnType<typeof openPilotSalesContract>>['dbAdmin'];

async function contendOnCashAttempt<Result>(
  dbAdmin: AdminDb,
  attemptId: string,
  first: () => Promise<Result>,
  second: () => Promise<Result>,
  firstResubmits: boolean
) {
  let release!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  let ready!: (pid: number) => void;
  const blocker = new Promise<number>(resolve => {
    ready = resolve;
  });
  const lock = dbAdmin.transaction(async tx => {
    await tx.execute(sql`select id from lead_payment_attempts where id = ${attemptId} for update`);
    const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    ready(row.pid);
    await held;
  });
  const actions: Promise<Result>[] = [];
  try {
    const pid = await Promise.race([blocker, lock.then(() => 0)]);
    const waitForUpdates = (count: number) =>
      vi.waitFor(
        async () => {
          const rows = await dbAdmin.execute<{ pid: number; depth: number }>(sql`
            with recursive blocked(pid, depth) as (
              select ${pid}::int, 0
              union all
              select a.pid, b.depth+1 from pg_stat_activity a join blocked b on b.pid = any(pg_blocking_pids(a.pid))
              where a.datname = current_database() and a.wait_event_type='Lock' and b.depth < 2
              and a.usename <> current_user
              and a.query ilike '%lead_payment_attempts%'
              and case when b.depth=0 and ${firstResubmits}
                then a.query ilike '%update %lead_payment_attempts%'
                else a.query ilike '%for no key update%' end
            ) select pid, max(depth)::int as depth from blocked where depth > 0 group by pid`);
          expect(new Set(rows.map(row => row.pid)).size).toBe(count);
          expect(Math.max(...rows.map(row => row.depth))).toBe(count);
          expect(rows).toHaveLength(count);
        },
        { timeout: 5000 }
      );
    async function start(action: () => Promise<Result>, count: number) {
      const result = action();
      actions.push(result);
      await Promise.race([
        waitForUpdates(count),
        result.then(() => {
          throw new Error(
            'The cash action finished without reaching the expected attempt row lock.'
          );
        }),
      ]);
    }
    await start(first, 1);
    await start(second, 2);
  } finally {
    release();
    await Promise.allSettled([lock, ...actions]);
  }
  await lock;
  return Promise.all(actions);
}

export function registerCashConcurrencyCases(getAdminDb: () => AdminDb) {
  it.each([
    { first: 'needs_info', second: 'needs_info', status: 'pending', abort: false },
    { first: 'needs_info', second: 'needs_info', status: 'pending', abort: true },
    { first: 'approve', second: 'needs_info', status: 'pending', abort: false },
    { first: 'resubmit', second: 'reject', status: 'needs_info', abort: false },
    { first: 'needs_info', second: 'needs_info', status: 'needs_info', abort: false },
  ] as const)(
    'commits one cash update and audit for $first versus $second from $status (rollback $abort)',
    async ({ first, second, status, abort }) => {
      firstWriter.abort = abort;
      firstWriter.rolledBack = false;
      const dbAdmin = getAdminDb();
      const tenantId = `pilot-cash-race-${randomUUID()}`;
      try {
        const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
        const { resubmitCashAttemptAction, verifyCashAttemptAction } =
          await import('@/features/admin/verification/actions/verification');
        const target = await seedPaymentAttempt(dbAdmin, fixture, 'race', {
          linked: first === 'approve' || first === 'resubmit',
        });
        const sameStatus = status === 'needs_info' && first === second;
        const replay = first === second && !sameStatus;
        const key = randomUUID();
        const version = sameStatus ? '2099-01-01 00:00:00.123456' : '2025-01-01 00:00:00.123456';
        await dbAdmin
          .update(leadPaymentAttempts)
          .set({ status, updatedAt: sql`${version}::timestamp` })
          .where(eq(leadPaymentAttempts.id, target.attemptId));

        const run = (decision: typeof first | typeof second, note: string) => {
          if (decision === 'resubmit') {
            useSession(fixture, 'agent');
            return resubmitCashAttemptAction({ attemptId: target.attemptId, note });
          }
          useSession(fixture, 'staff');
          return verifyCashAttemptAction({
            attemptId: target.attemptId,
            decision,
            note: replay ? 'first edit' : note,
            observedVersion: version,
            ...(decision === 'needs_info' ? { key: replay ? key : randomUUID() } : {}),
          });
        };
        const [left, right] = await contendOnCashAttempt(
          dbAdmin,
          target.attemptId,
          () => run(first, 'first edit'),
          () => run(second, 'second edit'),
          first === 'resubmit'
        );
        const [winner, loser] = left.success ? [left, right] : [right, left];
        expect(winner).toMatchObject({ success: true });
        expect(firstWriter.rolledBack).toBe(abort);
        if (abort) {
          expect(left).toMatchObject({ success: false });
          expect(right).toMatchObject({ success: true, data: { replay: false } });
        } else if (replay) expect(loser).toMatchObject({ success: true, data: { replay: true } });
        else expect(loser).toMatchObject({ success: false, code: 'CONFLICT' });

        const stored = await paymentAttemptState(dbAdmin, tenantId, target);
        const winningDecision = left.success ? first : second;
        const winningNote = replay || left.success ? 'first edit' : 'second edit';
        const auditAction =
          winningDecision === 'resubmit'
            ? 'PAYMENT_RESUBMITTED'
            : `VERIFY_PAYMENT_${winningDecision.toUpperCase()}`;
        expect(stored.audit).toMatchObject([
          { action: auditAction, metadata: { previousStatus: status, note: winningNote } },
        ]);
        expect(stored.attempt.status).toBe(
          {
            resubmit: 'pending',
            approve: 'succeeded',
            reject: 'rejected',
            needs_info: 'needs_info',
          }[winningDecision]
        );
        const [effects] = await dbAdmin.execute<{ n: number }>(sql`select count(*)::int n
          from notifications n join notification_preview_restrictions p on p.notification_id=n.id and p.tenant_id=n.tenant_id
          where n.tenant_id=${tenantId} and n.user_id=${fixture.agentId} and p.restricted`);
        expect(effects.n).toBe(winningDecision === 'needs_info' ? 1 : 0);
        if (sameStatus) {
          const [row] = await dbAdmin
            .select({ token: sql<string>`${leadPaymentAttempts.updatedAt}::text` })
            .from(leadPaymentAttempts)
            .where(eq(leadPaymentAttempts.id, target.attemptId));
          expect(row.token).toBe('2099-01-01 00:00:00.123457');
          expect(stored.attempt.verificationNote).toBe(winningNote);
        }
      } finally {
        await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
      }
    },
    30_000
  );

  it('refuses resubmission by staff or for a lead in another tenant', async () => {
    const dbAdmin = getAdminDb();
    const tenantId = `pilot-cash-actor-${randomUUID()}`;
    const otherTenantId = `pilot-cash-foreign-${randomUUID()}`;
    try {
      const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
      const other = await seedPilotSalesTenant(dbAdmin, otherTenantId, true);
      const local = await seedPaymentAttempt(dbAdmin, fixture, 'rejected', { status: 'rejected' });
      const otherLead = await seedLead(dbAdmin, other, 'foreign-lead');
      // An assigned agent still cannot resubmit an attempt whose lead belongs to another tenant.
      await dbAdmin
        .update(memberLeads)
        .set({ agentId: fixture.agentId })
        .where(eq(memberLeads.id, otherLead));
      const mismatched = await seedPaymentAttempt(dbAdmin, fixture, 'mismatch', {
        status: 'rejected',
      });
      await dbAdmin
        .update(leadPaymentAttempts)
        .set({ leadId: otherLead })
        .where(eq(leadPaymentAttempts.id, mismatched.attemptId));
      const foreign = { ...mismatched, leadId: otherLead };
      const localBefore = await paymentAttemptState(dbAdmin, tenantId, local);
      const foreignBefore = await paymentAttemptState(dbAdmin, tenantId, foreign);
      const { resubmitCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');

      useSession(fixture, 'staff');
      expect(await resubmitCashAttemptAction({ attemptId: local.attemptId })).toMatchObject({
        success: false,
        code: 'FORBIDDEN',
      });
      useSession(fixture, 'agent');
      const missing = await resubmitCashAttemptAction({ attemptId: `${tenantId}-missing` });
      expect(missing).toMatchObject({ success: false });
      expect(await resubmitCashAttemptAction({ attemptId: foreign.attemptId })).toEqual(missing);
      expect(await paymentAttemptState(dbAdmin, tenantId, local)).toEqual(localBefore);
      expect(await paymentAttemptState(dbAdmin, tenantId, foreign)).toEqual(foreignBefore);
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId, otherTenantId]);
    }
  }, 30_000);

  it('resubmits an existing cash attempt with a sub-millisecond timestamp', async () => {
    const dbAdmin = getAdminDb();
    const tenantId = `pilot-cash-precision-${randomUUID()}`;
    try {
      const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
      const target = await seedPaymentAttempt(dbAdmin, fixture, 'precision', {
        status: 'rejected',
        linked: true,
      });
      await dbAdmin
        .update(leadPaymentAttempts)
        .set({ updatedAt: sql`timestamp '2025-01-01 00:00:00.123456'` })
        .where(eq(leadPaymentAttempts.id, target.attemptId));
      const { resubmitCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      useSession(fixture, 'agent');

      expect(await resubmitCashAttemptAction({ attemptId: target.attemptId })).toEqual({
        success: true,
      });
      const stored = await paymentAttemptState(dbAdmin, tenantId, target);
      expect(stored.attempt).toMatchObject({ status: 'pending', isResubmission: true });
      expect(stored.audit).toMatchObject([{ action: 'PAYMENT_RESUBMITTED' }]);
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);
}
