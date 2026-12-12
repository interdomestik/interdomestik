import { LEAD_NOTICE_VERSION } from '@/features/agent/leads/lead-notice';
import type { assertNewSalesOpen } from '@interdomestik/database/pilot-switch';
import {
  auditLog,
  branches,
  leadPaymentAttempts,
  memberLeads,
  membershipCards,
  membershipPeriods,
  subscriptions,
  user,
} from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { TenantTransaction } from '@interdomestik/database/tenant';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import {
  cleanupPilotSalesTenants,
  seedPilotSalesTenant,
  type openPilotSalesContract,
} from '../../__tests__/pilot-sales.contract-test-support';

const request = vi.hoisted(() => ({
  authenticate: vi.fn(),
  hold: undefined as ((tx: TenantTransaction) => Promise<void>) | undefined,
  beforeConversion: undefined as (() => Promise<void>) | undefined,
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: request.authenticate }));
vi.mock('@/lib/member-activation-invite', () => ({
  sendMemberActivationInvite: () => Promise.resolve({ sent: false, reason: 'email_suppressed' }),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@interdomestik/database/pilot-switch', async original => {
  const actual = await original<typeof import('@interdomestik/database/pilot-switch')>();
  const check: typeof assertNewSalesOpen = async (tx, tenant) => {
    await actual.assertNewSalesOpen(tx, tenant);
    await request.hold?.(tx);
  };
  return { ...actual, assertNewSalesOpen: check };
});
vi.mock('@interdomestik/domain-leads/convert', async original => {
  const actual = await original<typeof import('@interdomestik/domain-leads/convert')>();
  const convertLeadToMember: typeof actual.convertLeadToMember = async (authority, input) => {
    await request.beforeConversion?.();
    return actual.convertLeadToMember(authority, input);
  };
  return { ...actual, convertLeadToMember };
});

type AdminDb = Awaited<ReturnType<typeof openPilotSalesContract>>['dbAdmin'];
type Fixture = Awaited<ReturnType<typeof seedPilotSalesTenant>>;
type SessionRole = 'agent' | 'staff';
function useSession(
  fixture: Fixture,
  role: SessionRole = 'agent',
  branchId: string | null = fixture.branchId
) {
  const id = role === 'agent' ? fixture.agentId : fixture.staffId;
  request.authenticate.mockResolvedValue({
    authority:
      role === 'agent'
        ? fixture.agentAuthority
        : mintTestTenantAuthority(fixture.tenantId, {
            purpose: 'session',
            role,
            userId: id,
            branchId,
          }),
    session: { user: { id, role, branchId, tenantId: fixture.tenantId } },
  });
}

async function seedLead(
  dbAdmin: AdminDb,
  { tenantId, branchId, agentId }: Fixture,
  suffix: string,
  status: (typeof memberLeads.$inferInsert)['status'] = 'new'
) {
  const leadId = `${tenantId}-${suffix}`;
  await dbAdmin.insert(memberLeads).values({
    id: leadId,
    tenantId,
    branchId,
    agentId,
    firstName: 'Fixture',
    lastName: 'Lead',
    email: `${leadId}@example.test`,
    phone: '+38349000000',
    status,
    consentNoticeVersion: LEAD_NOTICE_VERSION,
    consentCapturedAt: new Date(),
    consentCapturedBy: agentId,
    captureChannel: 'agent_assisted',
  });
  return leadId;
}

async function seedPaymentAttempt(
  dbAdmin: AdminDb,
  fixture: Fixture,
  suffix: string,
  {
    leadStatus = 'payment_pending',
    method = 'cash',
    status = 'pending',
  }: {
    leadStatus?: (typeof memberLeads.$inferInsert)['status'];
    method?: 'card' | 'cash';
    status?: 'pending' | 'rejected';
  } = {}
) {
  const leadId = await seedLead(dbAdmin, fixture, `${suffix}-lead`, leadStatus);
  const attemptId = `${fixture.tenantId}-${suffix}-attempt`;
  await dbAdmin.insert(leadPaymentAttempts).values({
    id: attemptId,
    tenantId: fixture.tenantId,
    leadId,
    method,
    status,
    amount: 2000,
    updatedAt: sql`timestamp '2026-01-02 00:00:00.123456'`,
  });
  return { leadId, attemptId };
}

async function paymentAttemptState(
  dbAdmin: AdminDb,
  tenantId: string,
  { leadId, attemptId }: { leadId: string; attemptId: string }
) {
  const [lead] = await dbAdmin.select().from(memberLeads).where(eq(memberLeads.id, leadId));
  const [attempt] = await dbAdmin
    .select()
    .from(leadPaymentAttempts)
    .where(eq(leadPaymentAttempts.id, attemptId));
  const audit = await dbAdmin
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.tenantId, tenantId), eq(auditLog.entityId, attemptId)));
  return { lead, attempt, audit };
}

export { paymentAttemptState, request, seedLead, seedPaymentAttempt, useSession };

async function cashState(db: AdminDb, tenantIds: string[]) {
  return Promise.all([
    db
      .select()
      .from(memberLeads)
      .where(inArray(memberLeads.tenantId, tenantIds))
      .orderBy(memberLeads.id),
    db
      .select()
      .from(leadPaymentAttempts)
      .where(inArray(leadPaymentAttempts.tenantId, tenantIds))
      .orderBy(leadPaymentAttempts.id),
    db
      .select()
      .from(auditLog)
      .where(and(inArray(auditLog.tenantId, tenantIds), ne(auditLog.action, 'action.refused')))
      .orderBy(auditLog.id),
    db.select().from(user).where(inArray(user.tenantId, tenantIds)).orderBy(user.id),
    db
      .select()
      .from(subscriptions)
      .where(inArray(subscriptions.tenantId, tenantIds))
      .orderBy(subscriptions.id),
    db
      .select()
      .from(membershipCards)
      .where(inArray(membershipCards.tenantId, tenantIds))
      .orderBy(membershipCards.id),
    db
      .select()
      .from(membershipPeriods)
      .where(inArray(membershipPeriods.tenantId, tenantIds))
      .orderBy(membershipPeriods.id),
  ]);
}

async function withCashActors(db: AdminDb, run: (home: Fixture, other: Fixture) => Promise<void>) {
  const ids = [`cash-denial-home-${randomUUID()}`, `cash-denial-other-${randomUUID()}`];
  try {
    const home = await seedPilotSalesTenant(db, ids[0], true);
    const other = await seedPilotSalesTenant(db, ids[1], true);
    await run(home, other);
  } finally {
    await cleanupPilotSalesTenants(db, ids);
  }
}

export function registerCashDenialCases(getAdminDb: () => AdminDb) {
  it('refuses another tenant cash attempt for both approval and resubmission without effects', async () => {
    const db = getAdminDb();
    await withCashActors(db, async (home, other) => {
      const pending = await seedPaymentAttempt(db, other, 'foreign-pending');
      const rejected = await seedPaymentAttempt(db, other, 'foreign-rejected', {
        status: 'rejected',
      });
      const before = await cashState(db, [home.tenantId, other.tenantId]);
      const { verifyCashAttemptAction, resubmitCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      useSession(home, 'staff');
      const approve = (attemptId: string) =>
        verifyCashAttemptAction({
          attemptId,
          decision: 'approve',
          observedVersion: '2026-01-02 00:00:00.123456',
        });
      const missingApproval = await approve(`${home.tenantId}-missing`);
      expect(missingApproval).toMatchObject({ success: false });
      expect(await approve(pending.attemptId)).toEqual(missingApproval);
      useSession(home, 'agent');
      const missingResubmit = await resubmitCashAttemptAction({
        attemptId: `${home.tenantId}-missing`,
      });
      expect(missingResubmit).toMatchObject({ success: false });
      expect(await resubmitCashAttemptAction({ attemptId: rejected.attemptId })).toEqual(
        missingResubmit
      );
      expect(await cashState(db, [home.tenantId, other.tenantId])).toEqual(before);
    });
  }, 30_000);

  it('refuses wrong and missing staff branches and allows the same tenant own branch', async () => {
    const db = getAdminDb();
    await withCashActors(db, async (home, other) => {
      const target = await seedPaymentAttempt(db, home, 'branch');
      const wrongBranch = `${home.tenantId}-other-branch`;
      await db
        .insert(branches)
        .values({ id: wrongBranch, tenantId: home.tenantId, name: 'Other', slug: 'other' });
      const { verifyCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      for (const branchId of [wrongBranch, null]) {
        await db.update(user).set({ branchId }).where(eq(user.id, home.staffId));
        const before = await cashState(db, [home.tenantId, other.tenantId]);
        useSession(home, 'staff', branchId);
        expect(
          await verifyCashAttemptAction({
            attemptId: target.attemptId,
            decision: 'approve',
            observedVersion: '2026-01-02 00:00:00.123456',
          })
        ).toMatchObject({ success: false });
        expect(await cashState(db, [home.tenantId, other.tenantId])).toEqual(before);
      }
      await db.update(user).set({ branchId: home.branchId }).where(eq(user.id, home.staffId));
      useSession(home, 'staff');
      expect(
        await verifyCashAttemptAction({
          attemptId: target.attemptId,
          decision: 'approve',
          observedVersion: '2026-01-02 00:00:00.123456',
        })
      ).toMatchObject({ success: true });
      const after = await paymentAttemptState(db, home.tenantId, target);
      expect(after.attempt).toMatchObject({ status: 'succeeded', verifiedBy: home.staffId });
      expect(after.lead.status).toBe('converted');
      expect(after.audit).toMatchObject([
        { action: 'VERIFY_PAYMENT_APPROVE', actorId: home.staffId },
      ]);
    });
  }, 30_000);

  it('refuses an unassigned same tenant agent and admits the assigned agent', async () => {
    const db = getAdminDb();
    await withCashActors(db, async (home, other) => {
      const target = await seedPaymentAttempt(db, home, 'assigned', { status: 'rejected' });
      const peerId = `${home.tenantId}-peer-agent`;
      await db.insert(user).values({
        id: peerId,
        tenantId: home.tenantId,
        branchId: home.branchId,
        name: 'Peer agent',
        email: `${peerId}@example.test`,
        emailVerified: true,
        role: 'agent',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const peer = {
        ...home,
        agentId: peerId,
        agentAuthority: mintTestTenantAuthority(home.tenantId, { userId: peerId, role: 'agent' }),
      };
      const before = await cashState(db, [home.tenantId, other.tenantId]);
      const { resubmitCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      useSession(peer, 'agent');
      expect(await resubmitCashAttemptAction({ attemptId: target.attemptId })).toMatchObject({
        success: false,
      });
      expect(await cashState(db, [home.tenantId, other.tenantId])).toEqual(before);
      useSession(home, 'agent');
      expect(await resubmitCashAttemptAction({ attemptId: target.attemptId })).toEqual({
        success: true,
      });
      const after = await paymentAttemptState(db, home.tenantId, target);
      expect(after.attempt).toMatchObject({ status: 'pending', isResubmission: true });
      expect(after.audit).toMatchObject([{ action: 'PAYMENT_RESUBMITTED', actorId: home.agentId }]);
    });
  }, 30_000);
}
