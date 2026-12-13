import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { assertNewSalesOpen, SalesClosedError } from '@interdomestik/database/pilot-switch';
import {
  auditLog,
  membershipBankAccounts,
  membershipPayments,
  membershipSales,
} from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { ROLES } from '@interdomestik/shared-auth';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { issueBankInvoiceInput } from './payment-facts-input';
import { sessionPrincipal } from './sale-authority';

const invoiceRequest = issueBankInvoiceInput.omit({ operationKey: true }).extend({
  receivingAccountRef: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$/u),
});
const denied = { ok: false, code: 'not_found' } as const;
const conflict = { ok: false, code: 'conflict' } as const;

function invoiceReceipt(invoice: typeof membershipPayments.$inferSelect, account: string) {
  if (invoice.channel !== 'bank_transfer' || invoice.receivingAccountRef !== account)
    return conflict;
  return {
    ok: true,
    invoice: {
      id: invoice.id,
      documentNumber: invoice.number,
      transferReference: invoice.transferReference,
      amountMkdMinor: invoice.amount,
    },
  } as const;
}

/** Issue one invoice from an existing individual sale and its authorized account. */
export async function issueOfficeBankInvoice(authority: TenantAuthority, input: unknown) {
  const actor = sessionPrincipal(authority, [ROLES.admin, ROLES.tenant_admin]);
  if (!actor) return denied;
  const request = invoiceRequest.safeParse(input);
  if (!request.success) return { ok: false, code: 'invalid' } as const;
  const { tenantId, userId } = actor;
  const { saleId, receivingAccountRef: account } = request.data;
  try {
    return await withPrincipalTenantContext(authority, async tx => {
      const [sale] = await tx
        .select()
        .from(membershipSales)
        .where(
          withTenant(
            tenantId,
            membershipSales.tenantId,
            and(
              eq(membershipSales.id, saleId),
              eq(membershipSales.kind, 'individual'),
              eq(membershipSales.channel, 'bank_transfer'),
              isNull(membershipSales.voidedAt)
            )
          )
        );
      if (!sale) return denied;
      const invoiceWhere = withTenant(
        tenantId,
        membershipPayments.tenantId,
        eq(membershipPayments.saleId, saleId)
      );
      const [existing] = await tx.select().from(membershipPayments).where(invoiceWhere);
      if (existing) return invoiceReceipt(existing, account);

      await assertNewSalesOpen(tx, tenantId);
      const [configured] = await tx
        .select({ ref: membershipBankAccounts.accountRef })
        .from(membershipBankAccounts)
        .where(
          withTenant(
            tenantId,
            membershipBankAccounts.tenantId,
            and(
              eq(membershipBankAccounts.legalEntityId, sale.legalEntityId),
              eq(membershipBankAccounts.accountRef, account),
              eq(membershipBankAccounts.active, true)
            )
          )
        );
      if (!configured) return denied;

      const [written] = await tx.execute<{ id: string }>(sql`
        insert into public.membership_payments (
          id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id,
          document_type, document_version, document_series, document_number,
          transfer_reference, receiving_account_ref
        ) values (
          ${sale.id}, ${tenantId}, ${sale.legalEntityId}, ${sale.id}, 'bank_transfer',
          ${sale.amountMkdMinor.toString()}::bigint, ${userId}, 'invoice', 1,
          'TRANSFER', ${sale.id}, ${'BANK-' + sale.id}, ${account}
        ) on conflict do nothing returning id
      `);
      const [saved] = await tx.select().from(membershipPayments).where(invoiceWhere);
      if (!saved) return conflict;
      if (written) {
        await tx.insert(auditLog).values({
          id: `membership.bank_invoice_issued:${written.id}`,
          tenantId,
          actorId: userId,
          actorRole: actor.role,
          action: 'membership.bank_invoice_issued',
          entityType: 'membership_payment',
          entityId: written.id,
          metadata: { saleId },
        });
      }
      return invoiceReceipt(saved, account);
    });
  } catch (error) {
    if (error instanceof SalesClosedError) return { ok: false, code: 'CLOSED' } as const;
    throw error;
  }
}
