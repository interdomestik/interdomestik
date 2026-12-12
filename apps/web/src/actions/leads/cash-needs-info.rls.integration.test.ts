import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '@interdomestik/database/schema';
import type { TenantTransaction } from '@interdomestik/database/tenant';
import {
  openDisposableClient,
  assertDisposableUrl,
} from '../../../../../packages/database/src/disposable-client';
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
      const value = await work(tx);
      await hooks.beforeCommit?.(tx);
      return value;
    });
  return { ...real, withTenantAuthority };
});

const {
  auditLog,
  notifications,
  notificationPreviewRestrictions: flags,
  leadPaymentAttempts: attempts,
  memberLeads,
  user,
  userLocalePreferences,
} = schema;
const version = '2026-01-02 00:00:00.123456';
type Fixture = Awaited<ReturnType<typeof seedPilotSalesTenant>>;
type Owner = Parameters<typeof seedPilotSalesTenant>[0];

describe.runIf(process.env.S8_STAFF_DETAIL_DB_PROOF === '1')(
  'cash information requests on restricted PostgreSQL',
  () => {
    let owner: Owner;
    let close: () => Promise<void>;
    beforeAll(async () => {
      expect(process.env.S8_STAFF_DETAIL_RUN_TOKEN).toMatch(/^[a-f0-9]{16}$/);
      const url = process.env.E2E_DATABASE_URL!;
      const runtime = new URL(process.env.DATABASE_URL_RLS!);
      assertDisposableUrl(runtime.href);
      expect(runtime.host).toBe(new URL(url).host);
      expect(runtime.pathname).toBe(new URL(url).pathname);
      expect(runtime.username).not.toBe(new URL(url).username);
      vi.stubEnv('DATABASE_URL', url);
      const client = openDisposableClient(url, { applicationName: 'cash_owner' });
      owner = drizzle(client, { schema });
      const { dbAdmin, dbRls, assertRlsConnectionRoleReady } =
        await import('@interdomestik/database/db');
      close = async () => {
        await Promise.all([client.end(), dbAdmin.$client.end(), dbRls.$client.end()]);
      };
      await assertRlsConnectionRoleReady();
    });
    afterAll(async () => {
      await close?.();
      vi.unstubAllEnvs();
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
    async function display(f: Fixture, attemptId: string) {
      const { getVerificationRequestDetails } =
        await import('@/features/admin/verification/server/queries/get-details');
      const detail = await getVerificationRequestDetails(
        {
          tenantId: f.tenantId,
          userRole: 'staff',
          scope: { branchId: f.branchId },
          authority: f.staffAuthority,
        },
        attemptId
      );
      expect(detail?.id).toBe(attemptId);
      return detail!.observedVersion;
    }
    const intent = (attemptId: string, observedVersion = version) => ({
      attemptId,
      observedVersion,
      key: randomUUID(),
      decision: 'needs_info',
      note: '  Clarify <amount>  ',
    });
    const submit = async (input: unknown) =>
      (await import('@/features/admin/verification/actions/verification')).verifyCashAttemptAction(
        input
      );
    async function effects(f: Fixture, count: number) {
      const rows = await owner
        .select()
        .from(notifications)
        .where(eq(notifications.tenantId, f.tenantId));
      const restrictions = await owner.select().from(flags).where(eq(flags.tenantId, f.tenantId));
      const audits = await owner
        .select()
        .from(auditLog)
        .where(
          and(eq(auditLog.tenantId, f.tenantId), eq(auditLog.action, 'VERIFY_PAYMENT_NEEDS_INFO'))
        );
      expect(rows).toHaveLength(count);
      expect(audits).toHaveLength(count);
      expect(restrictions).toHaveLength(count);
      for (const row of rows) {
        expect(row).toMatchObject({
          userId: f.agentId,
          type: 'payment_verification_update',
          actionUrl: '/agent/leads',
          title: 'Weitere Zahlungsinformationen benötigt',
        });
        expect(row.content).not.toContain('Clarify');
        expect(restrictions).toContainEqual({
          tenantId: f.tenantId,
          notificationId: row.id,
          restricted: true,
        });
      }
      return audits;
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
        expect((await effects(f, 1))[0]).toMatchObject({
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
        await effects(f, 2);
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
        await effects(f, 2);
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
        await effects(f, 0);
        await expect(
          decideCash(mintTestTenantAuthority(f.tenantId, actor), input)
        ).resolves.toMatchObject({ status: 'needs_info', replay: false });
        expect((await effects(f, 1))[0].actorId).toBe(f.operatorId);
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
        await owner
          .update(memberLeads)
          .set({ agentId: f.staffId })
          .where(eq(memberLeads.id, target.leadId));
        expect(await submit(a)).toMatchObject({ success: false, code: 'FORBIDDEN' });
        await owner
          .update(memberLeads)
          .set({ agentId: f.agentId })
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
        await effects(f, 0);
        expect(hooks.schedule).not.toHaveBeenCalled();
      }));

    it.each(['audit', 'inbox', 'restriction', 'commit'])(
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
          if (fault === 'restriction')
            await owner
              .insert(flags)
              .values({ notificationId: id, tenantId: other.tenantId, restricted: true });
          let disconnected = false;
          if (fault === 'commit')
            hooks.beforeCommit = async tx => {
              const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
              hooks.beforeCommit = undefined;
              const [ended] = await owner.execute<{
                ended: boolean;
              }>(sql`select pg_terminate_backend(pid,2000) as ended from pg_stat_activity where
        pid=${row.pid} and datname=current_database() and usename=${new URL(process.env.DATABASE_URL_RLS!).username} and state='idle in transaction'`);
              disconnected = ended?.ended === true;
            };
          expect(await submit(a)).toMatchObject({ success: false });
          expect(disconnected).toBe(fault === 'commit');
          expect(await paymentAttemptState(owner, f.tenantId, target)).toEqual(before);
          await effects(f, 0);
          expect(hooks.schedule).not.toHaveBeenCalled();
          await cleanupPilotSalesTenants(owner, [other.tenantId]);
          expect(await submit(a)).toMatchObject({ success: true, data: { replay: false } });
          await effects(f, 1);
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
