import {
  auditLog,
  leadPaymentAttempts,
  memberLeads,
  membershipCards,
  membershipPeriods,
  subscriptions,
  user,
} from '@interdomestik/database/schema';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { openPilotSalesContract } from '../../__tests__/pilot-sales.contract-test-support';

type AdminDb = Awaited<ReturnType<typeof openPilotSalesContract>>['dbAdmin'];

export function storedCash(db: AdminDb, tenantId: string, leadId: string) {
  return db.execute<{
    sale_id: string;
    sold_by: string;
    attempt_id: string | null;
    attempt_sale_id: string | null;
    audit_id: string | null;
  }>(sql`
    select s.id as sale_id, s.sold_by, a.id as attempt_id, a.sale_id as attempt_sale_id,
      log.id as audit_id
    from membership_sales s
    left join lead_payment_attempts a on a.tenant_id = s.tenant_id and a.lead_id = s.lead_id
    left join audit_log log on log.tenant_id = s.tenant_id and log.entity_id = a.id
    where s.tenant_id = ${tenantId} and s.lead_id = ${leadId}
  `);
}

export async function paymentAttemptState(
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

export async function cashState(db: AdminDb, tenantIds: string[]) {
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
