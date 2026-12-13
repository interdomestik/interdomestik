import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import * as schema from '@interdomestik/database/schema';
import type { TenantTransaction } from '@interdomestik/database/tenant';
import {
  useCashDatabase,
  display,
  effects,
  intent,
  submit,
  withRestrictionFault,
  terminateCashBackend,
  version,
} from './cash-needs-info.fixture';
import {
  cleanupPilotSalesTenants,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import {
  paymentAttemptState,
  request,
  seedPaymentAttempt,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';

const hooks = vi.hoisted(() => ({
  schedule: vi.fn(),
  send: vi.fn(),
  failed: vi.fn(),
  beforeCommit: undefined as ((tx: TenantTransaction) => Promise<void>) | undefined,
}));
vi.mock('next/server', async original => ({
  ...(await original<typeof import('next/server')>()),
  after: hooks.schedule,
}));
vi.mock('@interdomestik/domain-communications/email', () => ({ sendEmail: hooks.send }));
vi.mock('@interdomestik/database/tenant-authority-context', async original => {
  const real = await original<typeof import('@interdomestik/database/tenant-authority-context')>();
  const withTenantAuthority: typeof real.withTenantAuthority = (authority, work) =>
    real.withTenantAuthority(authority, async tx => {
      const value = await work(tx).catch(error => {
        hooks.failed(error);
        throw error;
      });
      await hooks.beforeCommit?.(tx);
      return value;
    });
  return { ...real, withTenantAuthority };
});

const attempts = schema.leadPaymentAttempts;
const { auditLog, notifications, memberLeads, user, userLocalePreferences } = schema;
type Fixture = Awaited<ReturnType<typeof seedPilotSalesTenant>>;
type Owner = Parameters<typeof seedPilotSalesTenant>[0];

describe.runIf(process.env.S8_STAFF_DETAIL_DB_PROOF === '1')(
  'cash information requests on restricted PostgreSQL',
  () => {
    let owner: Owner;
    useCashDatabase(database => {
      owner = database;
    });

    async function setup(
      run: (
        f: Fixture,
        target: Awaited<ReturnType<typeof seedPaymentAttempt>>,
        other: Fixture
      ) => Promise<void>
    ) {
      const ids = [randomUUID(), randomUUID()];
      hooks.schedule.mockReset();
      hooks.failed.mockReset();
      hooks.send.mockReset().mockResolvedValue({ success: true });
      try {
        const f = await seedPilotSalesTenant(owner, ids[0], true);
        const other = await seedPilotSalesTenant(owner, ids[1], true);
        await owner
          .insert(userLocalePreferences)
          .values({ tenantId: f.tenantId, userId: f.agentId, locale: 'de' });
        const target = await seedPaymentAttempt(owner, f, 'cash');
        useSession(f, 'staff');
        await run(f, target, other);
      } finally {
        hooks.beforeCommit = undefined;
        await cleanupPilotSalesTenants(owner, ids);
      }
    }
    it('compares the actual displayed microseconds, serializes edits and replays the exact intent', () =>
      setup(async (f, target) => {
        const first = await display(f, target.attemptId);
        expect(first).toBe(version);
        const a = intent(target.attemptId, first);
        const conflict = { success: false, code: 'CONFLICT' };
        expect(await submit(a)).toMatchObject({
          success: true,
          data: { replay: false, status: 'needs_info' },
        });
        expect(await submit(intent(target.attemptId, first))).toMatchObject(conflict);
        expect(await submit(a)).toMatchObject({ success: true, data: { replay: true } });
        const second = await display(f, target.attemptId);
        expect(second > first).toBe(true);
        expect((await effects(owner, f, 1))[0]).toMatchObject({
          actorId: f.staffId,
          metadata: { observedVersion: first, note: a.note, committedVersion: second },
        });
        for (const change of [{ note: a.note.trim() }, { observedVersion: second }])
          expect(await submit({ ...a, ...change })).toMatchObject(conflict);
        useSession({ ...f, staffId: f.operatorId }, 'staff');
        expect(await submit(a)).toMatchObject(conflict);
        useSession(f, 'staff', null);
        expect(await submit(a)).toMatchObject({ success: false });
        useSession(f, 'staff');
        const edit = { ...intent(target.attemptId, second), note: 'Edited' };
        expect(await submit(edit)).toMatchObject({ success: true, data: { replay: false } });
        expect(await submit(intent(target.attemptId, second))).toMatchObject(conflict);
        expect((await display(f, target.attemptId)) > second).toBe(true);
        await effects(owner, f, 2);
        useSession(f, 'agent');
        const { resubmitCashAttemptAction } =
          await import('@/features/admin/verification/actions/verification');
        expect(await resubmitCashAttemptAction({ attemptId: target.attemptId })).toMatchObject({
          success: true,
        });
        useSession(f, 'staff');
        expect(await submit(a)).toMatchObject({
          success: true,
          data: {
            replay: true,
            status: 'pending',
            isResubmission: true,
            observedVersion: await display(f, target.attemptId),
          },
        });
        for (const status of ['rejected', 'succeeded', 'canceled'] as const) {
          await owner
            .update(attempts)
            .set({ status, isResubmission: false })
            .where(eq(attempts.id, target.attemptId));
          expect(await submit(a)).toMatchObject({
            success: true,
            data: { replay: true, status, isResubmission: false },
          });
          expect(
            await submit(intent(target.attemptId, await display(f, target.attemptId)))
          ).toMatchObject(conflict);
        }
        await effects(owner, f, 2);
        expect(hooks.schedule).toHaveBeenCalledTimes(2);
      }));

    it('accepts only same-tenant session authority for a super admin cash decision', () =>
      setup(async (f, target, other) => {
        const { decideCash } = await import('@interdomestik/domain-leads/cash-decision');
        const { mintTestTenantAuthority } =
          await import('@interdomestik/database/testing/tenant-authority');
        const actor = { userId: f.operatorId, role: 'super_admin', purpose: 'session' } as const;
        const input = {
          ...intent(target.attemptId, await display(f, target.attemptId)),
          decision: 'needs_info' as const,
        };
        const before = await paymentAttemptState(owner, f.tenantId, target);
        for (const grant of [
          f.operatorAuthority,
          mintTestTenantAuthority(f.tenantId, { ...actor, accessTenantId: other.tenantId }),
        ]) {
          await expect(decideCash(grant, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
        }
        expect(await paymentAttemptState(owner, f.tenantId, target)).toEqual(before);
        await effects(owner, f, 0);
        await expect(
          decideCash(mintTestTenantAuthority(f.tenantId, actor), input)
        ).resolves.toMatchObject({ status: 'needs_info', replay: false });
        expect((await effects(owner, f, 1))[0].actorId).toBe(f.operatorId);
      }));

    it('refuses inadmissible actors and input before effects and retains wrapper refusal records', () =>
      setup(async (f, target, other) => {
        const a = intent(target.attemptId);
        const before = await paymentAttemptState(owner, f.tenantId, target);
        request.authenticate.mockResolvedValueOnce(null);
        expect(await submit(a)).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
        useSession(f, 'agent');
        expect(await submit(a)).toMatchObject({ success: false, code: 'FORBIDDEN' });
        useSession(other, 'staff');
        expect(await submit(a)).toMatchObject({ success: false });
        for (const branch of [null, other.branchId]) {
          useSession(f, 'staff', branch);
          expect(await submit(a)).toMatchObject({ success: false });
        }
        useSession(f, 'staff');
        const card = await seedPaymentAttempt(owner, f, 'card', { method: 'card' });
        const missing = await submit(intent(randomUUID()));
        expect(missing).toMatchObject({ success: false });
        expect(await submit(intent(card.attemptId))).toEqual(missing);
        for (const change of [
          { actorId: f.staffId },
          { tenantId: other.tenantId },
          { note: ' ' },
          { key: undefined },
          { decision: 'reject' },
          { key: a.key.toUpperCase() },
          { observedVersion: version.slice(0, -3) },
        ])
          expect(await submit({ ...a, ...change })).toMatchObject({ success: false });
        // Fixture-only reassignments must preserve the timestamp checked by the full snapshot.
        const updatedAt = sql`${memberLeads.updatedAt}`;
        await owner
          .update(memberLeads)
          .set({ agentId: f.staffId, updatedAt })
          .where(eq(memberLeads.id, target.leadId));
        expect(await submit(a)).toMatchObject({ success: false, code: 'FORBIDDEN' });
        await owner
          .update(memberLeads)
          .set({ agentId: f.agentId, updatedAt })
          .where(eq(memberLeads.id, target.leadId));
        await owner.update(user).set({ role: 'member' }).where(eq(user.id, f.agentId));
        expect(await submit(a)).toMatchObject({ success: false });
        expect(await paymentAttemptState(owner, f.tenantId, target)).toEqual(before);
        expect(
          await owner
            .select()
            .from(auditLog)
            .where(and(eq(auditLog.tenantId, f.tenantId), eq(auditLog.action, 'action.refused')))
        ).toContainEqual(
          expect.objectContaining({
            entityId: 'verification.verifyCashAttempt',
            actorId: f.agentId,
          })
        );
        await effects(owner, f, 0);
        expect(hooks.schedule).not.toHaveBeenCalled();
      }));

    it.for(['audit', 'inbox', 'restriction', 'commit'])(
      'rolls back %s failure and admits the identical retry',
      fault =>
        setup(async (f, target, other) => {
          const a = intent(target.attemptId);
          const digest = (ns: string) =>
            createHash('sha256')
              .update(JSON.stringify(['cash/v1', ns, f.tenantId, target.attemptId, a.key]))
              .digest('hex');
          const id = digest('inbox');
          const before = await paymentAttemptState(owner, f.tenantId, target);
          // A foreign primary key is invisible to the scoped receipt lookup. The INSERT must fail.
          if (fault === 'audit')
            await owner.insert(auditLog).values({
              tenantId: other.tenantId,
              id: digest('receipt'),
              action: 'fixture',
              entityType: 'fixture',
            });
          if (fault === 'inbox')
            await owner.insert(notifications).values({
              tenantId: other.tenantId,
              userId: other.agentId,
              id,
              title: 'collision',
              content: 'fixture',
              type: 'system',
            });
          let disconnected = Promise.resolve(false);
          if (fault === 'commit')
            hooks.beforeCommit = async tx => {
              const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
              hooks.beforeCommit = undefined;
              // The driver can reject on socket close before the owner receives confirmation.
              disconnected = terminateCashBackend(owner, row.pid);
              await disconnected;
            };
          const result =
            fault === 'restriction'
              ? await withRestrictionFault(id, () => submit(a))
              : await submit(a);
          expect(result).toMatchObject({ success: false });
          if (fault === 'restriction')
            expect(hooks.failed.mock.lastCall?.[0]).toMatchObject({
              cause: {
                code: '23503',
                constraint_name: 'notification_preview_restrictions_notification_fk',
              },
            });
          expect(await disconnected).toBe(fault === 'commit');
          expect(await paymentAttemptState(owner, f.tenantId, target)).toEqual(before);
          await effects(owner, f, 0);
          expect(hooks.schedule).not.toHaveBeenCalled();
          await cleanupPilotSalesTenants(owner, [other.tenantId]);
          expect(await submit(a)).toMatchObject({ success: true, data: { replay: false } });
          await effects(owner, f, 1);
          expect(hooks.schedule).toHaveBeenCalledTimes(1);
          await owner
            .update(memberLeads)
            .set({ agentId: f.staffId })
            .where(eq(memberLeads.id, target.leadId));
          await hooks.schedule.mock.calls[0][0]();
          expect(hooks.send).not.toHaveBeenCalled();
        })
    );
  }
);
