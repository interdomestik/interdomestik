import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  auditLog,
  membershipBankStatementItems,
  membershipPayments,
  membershipPaymentSettlements,
} from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { ROLES } from '@interdomestik/shared-auth';
import { and, eq, isNull, sql } from 'drizzle-orm';

import { verifyPaymentInput } from './payment-facts-input';
import { sessionPrincipal } from './sale-authority';

const request = verifyPaymentInput.options[1].omit({ operationKey: true });
const denied = { ok: false, code: 'not_found' } as const;
const mismatch = { ok: false, code: 'proof_unavailable' } as const;

function settlementWhere(tenantId: string, paymentId: string) {
  return withTenant(
    tenantId,
    membershipPaymentSettlements.tenantId,
    eq(membershipPaymentSettlements.paymentId, paymentId)
  );
}

async function settlementReadBack(
  tx: TenantTransaction,
  tenantId: string,
  paymentId: string,
  account: string,
  item: string,
  verifier: string
) {
  const [stored] = await tx
    .select()
    .from(membershipPaymentSettlements)
    .where(settlementWhere(tenantId, paymentId));
  if (
    stored?.verifierId !== verifier ||
    stored.statementAccountRef !== account ||
    stored.statementItemRef !== item
  )
    return { ok: false, code: 'conflict' } as const;
  return { ok: true, id: stored.id } as const;
}

export async function verifyOfficeBankTransfer(authority: TenantAuthority, input: unknown) {
  const actor = sessionPrincipal(authority, [ROLES.admin, ROLES.tenant_admin]);
  if (!actor) return denied;
  const parsed = request.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'invalid' } as const;
  const { tenantId, userId } = actor;
  const { paymentId, statementAccountRef: account, statementItemRef: transaction } = parsed.data;
  return await withPrincipalTenantContext(authority, async tx => {
    const [invoice] = await tx
      .select()
      .from(membershipPayments)
      .where(
        withTenant(
          tenantId,
          membershipPayments.tenantId,
          and(eq(membershipPayments.id, paymentId), eq(membershipPayments.channel, 'bank_transfer'))
        )
      );
    if (!invoice || invoice.issuerId === userId) return denied;
    if (!invoice.transferReference || invoice.receivingAccountRef !== account) return mismatch;

    const [credit] = await tx
      .select()
      .from(membershipBankStatementItems)
      .where(
        withTenant(
          tenantId,
          membershipBankStatementItems.tenantId,
          and(
            eq(membershipBankStatementItems.legalEntityId, invoice.legalEntityId),
            eq(membershipBankStatementItems.accountRef, account),
            eq(membershipBankStatementItems.bankTransactionId, transaction),
            isNull(membershipBankStatementItems.reversesItemId)
          )
        )
      );
    if (
      !credit ||
      credit.recorderId === userId ||
      credit.amount !== invoice.amount ||
      credit.transferReference !== invoice.transferReference
    )
      return mismatch;

    const [lockedCredit] = await tx
      .select({
        lock: sql`pg_catalog.pg_advisory_xact_lock(
          pg_catalog.hashtextextended(${'wp08:bank-credit:' + tenantId + ':' + credit.id}, 0)
        )`,
      })
      .from(membershipBankStatementItems)
      .where(
        withTenant(
          tenantId,
          membershipBankStatementItems.tenantId,
          eq(membershipBankStatementItems.id, credit.id)
        )
      );
    if (!lockedCredit) return mismatch;
    const [reversal] = await tx
      .select({ id: membershipBankStatementItems.id })
      .from(membershipBankStatementItems)
      .where(
        withTenant(
          tenantId,
          membershipBankStatementItems.tenantId,
          eq(membershipBankStatementItems.reversesItemId, credit.id)
        )
      );
    if (reversal) return { ok: false, code: 'reconciliation_required' } as const;

    const [verified] = await tx.execute<{ id: string }>(sql`
      insert into public.membership_payment_settlements (
        tenant_id, legal_entity_id, payment_id, channel, amount_mkd_minor,
        issuer_id, verifier_id, statement_account_ref, statement_item_ref, transfer_reference
      ) values (
        ${tenantId}, ${invoice.legalEntityId}, ${invoice.id}, 'bank_transfer',
        ${invoice.amount.toString()}::bigint, ${invoice.issuerId}, ${userId},
        ${account}, ${transaction}, ${invoice.transferReference}
      ) on conflict do nothing returning id
    `);
    if (!verified) return settlementReadBack(tx, tenantId, paymentId, account, transaction, userId);
    await tx.insert(auditLog).values({
      id: `membership.bank_transfer_verified:${verified.id}`,
      tenantId,
      actorId: userId,
      actorRole: actor.role,
      action: 'membership.bank_transfer_verified',
      entityType: 'membership_payment',
      entityId: invoice.id,
      metadata: { statementItemId: credit.id, saleId: invoice.saleId },
    });
    return { ok: true, id: verified.id } as const;
  });
}
