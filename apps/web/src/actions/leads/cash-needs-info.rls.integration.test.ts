import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { paymentCopy } from '@/lib/notifications/payment-notice';
import {
  auditLog,
  leadPaymentAttempts as attempts,
  memberLeads,
  user,
} from '@interdomestik/database/schema';
import { hooks, useCashSetup } from './cash-needs-info.test-support';
import { display, effects, intent, submit, version } from './cash-needs-info.fixture';
import {
  paymentAttemptState,
  request,
  seedPaymentAttempt,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';

describe.runIf(process.env.S8_STAFF_DETAIL_DB_PROOF === '1')(
  'cash information requests on restricted PostgreSQL',
  () => {
    const setup = useCashSetup();

    it('compares the actual displayed microseconds, serializes edits and replays the exact intent', () =>
      setup(
        async (owner, f, target) => {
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
        },
        { linked: true }
      ));

    it('accepts only same-tenant session authority for a super admin cash decision', () =>
      setup(async (owner, f, target, other) => {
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
          await expect(decideCash(grant, input, paymentCopy)).rejects.toMatchObject({
            code: 'FORBIDDEN',
          });
        }
        expect(await paymentAttemptState(owner, f.tenantId, target)).toEqual(before);
        await effects(owner, f, 0);
        await expect(
          decideCash(mintTestTenantAuthority(f.tenantId, actor), input, paymentCopy)
        ).resolves.toMatchObject({ status: 'needs_info', replay: false });
        expect((await effects(owner, f, 1))[0].actorId).toBe(f.operatorId);
      }));

    it('refuses inadmissible actors and input before effects and retains wrapper refusal records', () =>
      setup(async (owner, f, target, other) => {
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
  }
);
