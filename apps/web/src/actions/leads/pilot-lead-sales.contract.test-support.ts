import { readPilotSwitch } from '@interdomestik/database/pilot-switch';
import {
  auditLog,
  leadPaymentAttempts,
  memberLeads,
  membershipSales,
} from '@interdomestik/database/schema';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import {
  cleanupPilotSalesTenants,
  finishSaleDuringPilotFlip,
  openPilotSalesContract,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import {
  acceptedCash,
  paymentAttemptState,
  request,
  seedLead,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';

const nextId = vi.hoisted(() => vi.fn<() => string | undefined>());
vi.mock('nanoid', async importOriginal => {
  const actual = await importOriginal<typeof import('nanoid')>();
  return { ...actual, nanoid: (size?: number) => nextId() ?? actual.nanoid(size) };
});
export function pilotLeadCases() {
  let contract: Awaited<ReturnType<typeof openPilotSalesContract>> | undefined;
  beforeAll(async () => {
    contract = await openPilotSalesContract();
  });
  afterAll(async () => {
    await contract?.close();
  });
  return {
    makerPrivileges: async () => {
      const privileges = await contract!.dbRls.execute(sql`
      select has_table_privilege(current_user, 'public.audit_log', 'SELECT') as can_read,
             has_table_privilege(current_user, 'public.audit_log', 'INSERT') as can_append,
             has_table_privilege(current_user, 'public.audit_log', 'UPDATE') as can_update,
             has_table_privilege(current_user, 'public.audit_log', 'DELETE') as can_delete
    `);
      expect(privileges[0]).toEqual({
        can_read: true,
        can_append: true,
        can_update: false,
        can_delete: false,
      });
    },
    recordMaker: async () => {
      const { dbAdmin } = contract!;
      const tenantId = `pilot-cash-maker-${randomUUID()}`;
      try {
        const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
        const leadId = await seedLead(dbAdmin, fixture, 'open');
        useSession(fixture);
        const { startPaymentAction } = await import('./payment');
        const input = await acceptedCash(dbAdmin, fixture, leadId);
        // This tenant is in Kosovo: its agent takes the euro price, and denar is no accepted offer.
        expect(input.collectionCurrency).toBe('EUR');
        expect(await startPaymentAction({ ...input, collectionCurrency: 'MKD' })).toMatchObject({
          success: false,
          code: 'stale_offer',
        });
        expect(
          await dbAdmin
            .select({ id: membershipSales.id })
            .from(membershipSales)
            .where(eq(membershipSales.tenantId, tenantId))
        ).toEqual([]);
        expect(await startPaymentAction(input)).toMatchObject({ success: true });
        const attempts = await dbAdmin
          .select({
            id: leadPaymentAttempts.id,
            amount: leadPaymentAttempts.amount,
            currency: leadPaymentAttempts.currency,
            price: membershipSales.listPriceMinor,
          })
          .from(leadPaymentAttempts)
          .innerJoin(membershipSales, eq(membershipSales.id, leadPaymentAttempts.saleId))
          .where(eq(leadPaymentAttempts.leadId, leadId));
        expect(attempts).toHaveLength(1);
        expect(attempts[0]).toMatchObject({
          amount: Number(attempts[0].price),
          currency: 'EUR',
        });
        const attemptId = attempts[0].id;
        const { audit } = await paymentAttemptState(dbAdmin, tenantId, { leadId, attemptId });
        expect(audit).toMatchObject([
          {
            id: `lead.cash_attempt_created:${attemptId}`,
            tenantId,
            actorId: fixture.agentId,
            actorRole: 'agent',
            action: 'lead.cash_attempt_created',
            entityType: 'payment_attempt',
            entityId: attemptId,
          },
        ]);
      } finally {
        await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
      }
    },
    refuseStatusOnly: async () => {
      const { dbAdmin } = contract!;
      const tenantId = `pilot-cash-status-only-${randomUUID()}`;
      try {
        const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
        const leadId = await seedLead(dbAdmin, fixture, 'open');
        useSession(fixture);
        const { updateLeadStatusAction } = await import('./update');
        expect(await updateLeadStatusAction({ leadId, status: 'payment_pending' })).toMatchObject({
          success: false,
          code: 'VALIDATION_ERROR',
        });
        expect(
          await dbAdmin
            .select({ status: memberLeads.status })
            .from(memberLeads)
            .where(eq(memberLeads.id, leadId))
        ).toEqual([{ status: 'new' }]);
        expect(
          await dbAdmin
            .select()
            .from(leadPaymentAttempts)
            .where(eq(leadPaymentAttempts.leadId, leadId))
        ).toEqual([]);
        expect(
          await dbAdmin
            .select()
            .from(auditLog)
            .where(
              and(eq(auditLog.tenantId, tenantId), eq(auditLog.action, 'lead.cash_attempt_created'))
            )
        ).toEqual([]);
      } finally {
        await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
      }
    },
    auditRollback: async () => {
      const { dbAdmin } = contract!;
      const tenantId = `pilot-cash-maker-rollback-${randomUUID()}`;
      try {
        const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
        const leadId = await seedLead(dbAdmin, fixture, 'rolled-back');
        const suffix = randomUUID();
        const attemptId = `pay_attempt_${suffix}`;
        await dbAdmin.insert(auditLog).values({
          id: `lead.cash_attempt_created:${attemptId}`,
          tenantId,
          action: 'fixture.audit_key_occupied',
          entityType: 'payment_attempt',
          entityId: attemptId,
        });
        const before = await paymentAttemptState(dbAdmin, tenantId, { leadId, attemptId });
        const { startPaymentAction } = await import('./payment');
        const { startPayment } = await import('@interdomestik/domain-leads');
        useSession(fixture);
        const input = await acceptedCash(dbAdmin, fixture, leadId);
        nextId.mockClear();
        nextId.mockReturnValueOnce(suffix);

        expect(await startPaymentAction(input)).toMatchObject({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
        });
        expect(nextId).toHaveReturnedWith(suffix);
        expect(await paymentAttemptState(dbAdmin, tenantId, { leadId, attemptId })).toEqual(before);
        nextId.mockReturnValueOnce(suffix);
        await expect(
          startPayment(
            {
              authority: fixture.agentAuthority,
              agentId: fixture.agentId,
              branchId: fixture.branchId,
            },
            input
          )
        ).rejects.toMatchObject({ cause: { code: '23505', constraint_name: 'audit_log_pkey' } });
        expect(await paymentAttemptState(dbAdmin, tenantId, { leadId, attemptId })).toEqual(before);
        expect(
          await dbAdmin
            .select({ id: leadPaymentAttempts.id })
            .from(leadPaymentAttempts)
            .where(eq(leadPaymentAttempts.leadId, leadId))
        ).toEqual([]);
        expect(
          await dbAdmin
            .select({ id: membershipSales.id })
            .from(membershipSales)
            .where(eq(membershipSales.tenantId, tenantId))
        ).toEqual([]);
      } finally {
        nextId.mockReset();
        await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
      }
    },
    isolateSales: async () => {
      const { dbAdmin } = contract!;
      const tenantIds = [`pilot-lead-closed-${randomUUID()}`, `pilot-lead-open-${randomUUID()}`];
      try {
        const a = await seedPilotSalesTenant(dbAdmin, tenantIds[0], false);
        const b = await seedPilotSalesTenant(dbAdmin, tenantIds[1], true);
        const { startPaymentAction } = await import('./payment');
        const { updateLeadStatusAction } = await import('./update');
        const { updateLeadStatus } = await import('@/features/agent/leads/actions');
        const { withTenantAuthority } =
          await import('@interdomestik/database/tenant-authority-context');
        const aLead = await seedLead(dbAdmin, a, 'closed');
        const bLead = await seedLead(dbAdmin, b, 'inflight');
        const laterLead = await seedLead(dbAdmin, b, 'after-close');
        const start = async (owner: typeof a, leadId: string) =>
          startPaymentAction(await acceptedCash(dbAdmin, owner, leadId));
        const leadWrites = async (id: string, status: string, attempts: number) => {
          expect(
            await dbAdmin
              .select({ status: memberLeads.status })
              .from(memberLeads)
              .where(eq(memberLeads.id, id))
          ).toEqual([{ status }]);
          expect(
            await dbAdmin
              .select()
              .from(leadPaymentAttempts)
              .where(eq(leadPaymentAttempts.leadId, id))
          ).toHaveLength(attempts);
        };
        expect(
          await withTenantAuthority(a.agentAuthority, tx =>
            readPilotSwitch(tx, b.tenantId, 'new_sales')
          )
        ).toMatchObject({ state: 'closed', wellFormed: false });
        useSession(a);
        expect(await start(a, aLead)).toMatchObject({ success: false, code: 'CLOSED' });
        expect(await updateLeadStatus(aLead, 'payment_pending')).toMatchObject({
          success: false,
          code: 'VALIDATION_ERROR',
        });
        expect(await updateLeadStatusAction({ leadId: aLead, status: 'converted' })).toMatchObject({
          success: false,
          code: 'CLOSED',
        });
        expect(await start(b, bLead)).toMatchObject({ success: false });
        await leadWrites(aLead, 'new', 0);
        await leadWrites(bLead, 'new', 0);

        useSession(b, 'staff');
        expect(await start(b, bLead)).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
        await leadWrites(bLead, 'new', 0);
        useSession(b);
        expect(
          await startPaymentAction({
            ...(await acceptedCash(dbAdmin, b, bLead)),
            tenantId: a.tenantId,
          })
        ).toMatchObject({ success: false });
        await leadWrites(bLead, 'new', 0);

        const inflight = await acceptedCash(dbAdmin, b, bLead);
        expect(
          await finishSaleDuringPilotFlip({
            dbAdmin,
            operatorAuthority: b.operatorAuthority,
            expectedRevision: 1,
            intercept: hold => {
              request.hold = hold;
            },
            sell: () => startPaymentAction(inflight),
          })
        ).toMatchObject({ success: true });
        await leadWrites(bLead, 'payment_pending', 1);
        expect(await start(b, laterLead)).toMatchObject({ success: false, code: 'CLOSED' });
        await leadWrites(laterLead, 'new', 0);
      } finally {
        await cleanupPilotSalesTenants(dbAdmin, tenantIds);
      }
    },
  };
}
