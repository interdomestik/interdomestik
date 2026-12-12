import { readPilotSwitch } from '@interdomestik/database/pilot-switch';
import { auditLog, leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cleanupPilotSalesTenants,
  finishSaleDuringPilotFlip,
  openPilotSalesContract,
  pilotSalesContractEnabled,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import {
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
export function registerPilotLeadCases(mode: 'serial' | 'race') {
  describe.runIf(pilotSalesContractEnabled)('lead sales under a restricted PostgreSQL role', () => {
    let contract: Awaited<ReturnType<typeof openPilotSalesContract>> | undefined;
    beforeAll(async () => {
      contract = await openPilotSalesContract();
    });
    afterAll(async () => {
      await contract?.close();
    });

    if (mode === 'serial') {
      it('can append and read maker evidence with the runtime role, without update or delete', async () => {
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
      });

      it.each(['payment action', 'lead status action'])(
        'records the maker for the %s',
        async entry => {
          const { dbAdmin } = contract!;
          const tenantId = `pilot-cash-maker-${randomUUID()}`;
          try {
            const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
            const leadId = await seedLead(dbAdmin, fixture, 'open');
            useSession(fixture);
            const { startPaymentAction } = await import('./payment');
            const { updateLeadStatusAction } = await import('./update');
            if (entry === 'payment action') {
              expect(
                await startPaymentAction({
                  leadId,
                  amountCents: 2000,
                  method: 'cash',
                  priceId: 'standard',
                })
              ).toMatchObject({ success: true });
            } else {
              expect(
                await updateLeadStatusAction({ leadId, status: 'payment_pending' })
              ).toMatchObject({
                success: true,
              });
            }
            const attempts = await dbAdmin
              .select({ id: leadPaymentAttempts.id })
              .from(leadPaymentAttempts)
              .where(eq(leadPaymentAttempts.leadId, leadId));
            expect(attempts).toHaveLength(1);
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
        }
      );

      it('rolls the lead and cash attempt back when the audit insert fails', async () => {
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
          nextId.mockClear();
          nextId.mockReturnValueOnce(suffix);

          const input = { leadId, amountCents: 2000, method: 'cash', priceId: 'standard' } as const;
          expect(await startPaymentAction(input)).toMatchObject({
            success: false,
            code: 'INTERNAL_SERVER_ERROR',
          });
          expect(nextId).toHaveReturnedWith(suffix);
          expect(await paymentAttemptState(dbAdmin, tenantId, { leadId, attemptId })).toEqual(
            before
          );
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
          expect(await paymentAttemptState(dbAdmin, tenantId, { leadId, attemptId })).toEqual(
            before
          );
          expect(
            await dbAdmin
              .select({ id: leadPaymentAttempts.id })
              .from(leadPaymentAttempts)
              .where(eq(leadPaymentAttempts.leadId, leadId))
          ).toEqual([]);
        } finally {
          nextId.mockReset();
          await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
        }
      });
    }
    if (mode === 'race') {
      it('isolates S1/S1b across tenants and finishes an in-flight sale before closing the switch', async () => {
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
          const start = (leadId: string) =>
            startPaymentAction({ leadId, amountCents: 2000, method: 'cash', priceId: 'standard' });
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
          expect(await start(aLead)).toMatchObject({ success: false, code: 'CLOSED' });
          expect(await updateLeadStatus(aLead, 'payment_pending')).toMatchObject({
            success: false,
            code: 'CLOSED',
          });
          expect(
            await updateLeadStatusAction({ leadId: aLead, status: 'converted' })
          ).toMatchObject({
            success: false,
            code: 'CLOSED',
          });
          expect(await start(bLead)).toMatchObject({ success: false });
          await leadWrites(aLead, 'new', 0);
          await leadWrites(bLead, 'new', 0);

          useSession(b, 'staff');
          expect(await start(bLead)).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
          await leadWrites(bLead, 'new', 0);
          useSession(b);
          expect(
            await startPaymentAction({
              leadId: bLead,
              amountCents: 2000,
              method: 'cash',
              priceId: 'standard',
              tenantId: a.tenantId,
            })
          ).toMatchObject({ success: false });
          await leadWrites(bLead, 'new', 0);

          expect(
            await finishSaleDuringPilotFlip({
              dbAdmin,
              operatorAuthority: b.operatorAuthority,
              expectedRevision: 1,
              intercept: hold => {
                request.hold = hold;
              },
              sell: () => start(bLead),
            })
          ).toMatchObject({ success: true });
          await leadWrites(bLead, 'payment_pending', 1);
          expect(await start(laterLead)).toMatchObject({ success: false, code: 'CLOSED' });
          await leadWrites(laterLead, 'new', 0);
        } finally {
          await cleanupPilotSalesTenants(dbAdmin, tenantIds);
        }
      }, 30_000);
    }
  });
}
