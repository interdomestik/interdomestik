import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  auditLog,
  membershipCashHandIns,
  membershipPayments,
  membershipPaymentSettlements,
  user,
} from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { ROLES } from '@interdomestik/shared-auth';
import { and, eq, sql } from 'drizzle-orm';

import { recordCashHandInInput, verifyPaymentInput } from './payment-facts-input';
import { sessionPrincipal, type SalePrincipal } from './sale-authority';

const denied = { ok: false, code: 'not_found' } as const;
const invalid = { ok: false, code: 'invalid' } as const;
const conflict = { ok: false, code: 'conflict' } as const;
// Hand-in and verification are unique per immutable payment. The actor and stored receipt
// identify a retry, so this private entry does not accept a separate caller-supplied key.
const handInRequest = recordCashHandInInput.omit({ operationKey: true });
const verifyRequest = verifyPaymentInput.options[0].omit({ operationKey: true });

function byId(tenantId: string, id: string) {
  return withTenant(
    tenantId,
    membershipPayments.tenantId,
    and(eq(membershipPayments.id, id), eq(membershipPayments.channel, 'cash'))
  );
}

async function cashPayment(tx: TenantTransaction, tenantId: string, id: string) {
  const scoped = byId(tenantId, id);
  const [visible] = await tx.select().from(membershipPayments).where(scoped);
  if (!visible?.officeId) return null;
  const [officeLock] = await tx
    .select({
      lock: sql`pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('wp08:cash-office:' ||
          pg_catalog.jsonb_build_array(${tenantId}::text, ${visible.officeId}::text)::text, 0)
      )`,
    })
    .from(membershipPayments)
    .where(scoped);
  if (!officeLock) return null;
  const [paymentLock] = await tx
    .select({
      lock: sql`pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(${'wp08:cash:' + id}, 0)
      )`,
    })
    .from(membershipPayments)
    .where(scoped);
  if (!paymentLock) return null;
  const [payment] = await tx.select().from(membershipPayments).where(scoped);
  return payment ?? null;
}

async function audit(
  tx: TenantTransaction,
  actor: SalePrincipal,
  payment: typeof membershipPayments.$inferSelect,
  event: 'membership.cash_handed_in' | 'membership.cash_verified'
) {
  await tx.insert(auditLog).values({
    id: `${event}:${payment.id}`,
    tenantId: actor.tenantId,
    actorId: actor.userId,
    actorRole: actor.role,
    action: event,
    entityType: 'membership_payment',
    entityId: payment.id,
    metadata: { officeId: payment.officeId, saleId: payment.saleId },
  });
}

export async function handInOfficeCash(authority: TenantAuthority, input: unknown) {
  const actor = sessionPrincipal(authority, [ROLES.staff]);
  if (!actor?.branchId) return denied;
  const request = handInRequest.safeParse(input);
  if (!request.success) return invalid;
  const { tenantId, userId, branchId } = actor;

  return await withPrincipalTenantContext(authority, async tx => {
    const payment = await cashPayment(tx, tenantId, request.data.paymentId);
    if (!payment || payment.issuerId !== userId || payment.officeId !== branchId) return denied;
    const existingWhere = withTenant(
      tenantId,
      membershipCashHandIns.tenantId,
      eq(membershipCashHandIns.paymentId, payment.id)
    );
    const [existing] = await tx
      .select({ id: membershipCashHandIns.id })
      .from(membershipCashHandIns)
      .where(existingWhere);
    if (existing) return { ok: true, id: existing.id } as const;

    const leads = await tx
      .select({ id: user.id })
      .from(user)
      .where(
        withTenant(
          tenantId,
          user.tenantId,
          and(eq(user.branchId, branchId), eq(user.role, ROLES.tenant_admin))
        )
      )
      .limit(2)
      .for('share');
    if (leads.length !== 1 || leads[0].id === userId) return conflict;

    const [row] = await tx.execute<{ id: string }>(sql`
      insert into public.membership_cash_hand_ins (
        tenant_id, legal_entity_id, payment_id, office_id, collector_id, receiver_id
      ) values (
        ${tenantId}, ${payment.legalEntityId}, ${payment.id}, ${branchId}, ${userId}, ${leads[0].id}
      ) returning id
    `);
    await audit(tx, actor, payment, 'membership.cash_handed_in');
    return { ok: true, id: row.id } as const;
  });
}

export async function verifyOfficeCash(authority: TenantAuthority, input: unknown) {
  const actor = sessionPrincipal(authority, [ROLES.admin, ROLES.tenant_admin]);
  if (!actor) return denied;
  const request = verifyRequest.safeParse(input);
  if (!request.success) return invalid;
  const { tenantId, userId } = actor;

  return await withPrincipalTenantContext(authority, async tx => {
    const payment = await cashPayment(tx, tenantId, request.data.paymentId);
    if (!payment || payment.issuerId === userId) return denied;
    const [handIn] = await tx
      .select({ id: membershipCashHandIns.id })
      .from(membershipCashHandIns)
      .where(
        withTenant(
          tenantId,
          membershipCashHandIns.tenantId,
          eq(membershipCashHandIns.paymentId, payment.id)
        )
      );
    if (!handIn) return conflict;

    const [existing] = await tx
      .select({
        id: membershipPaymentSettlements.id,
        verifier: membershipPaymentSettlements.verifierId,
      })
      .from(membershipPaymentSettlements)
      .where(
        withTenant(
          tenantId,
          membershipPaymentSettlements.tenantId,
          eq(membershipPaymentSettlements.paymentId, payment.id)
        )
      );
    if (existing)
      return existing.verifier === userId ? ({ ok: true, id: existing.id } as const) : conflict;

    const [row] = await tx.execute<{ id: string }>(sql`
      insert into public.membership_payment_settlements (
        tenant_id, legal_entity_id, payment_id, channel, amount_mkd_minor,
        issuer_id, verifier_id, cash_hand_in_payment_id
      ) values (
        ${tenantId}, ${payment.legalEntityId}, ${payment.id}, 'cash',
        ${payment.amount.toString()}::bigint, ${payment.issuerId}, ${userId}, ${payment.id}
      ) returning id
    `);
    await audit(tx, actor, payment, 'membership.cash_verified');
    return { ok: true, id: row.id } as const;
  });
}
