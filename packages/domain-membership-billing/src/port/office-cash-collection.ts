import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { assertNewSalesOpen, SalesClosedError } from '@interdomestik/database/pilot-switch';
import { auditLog, membershipPayments, tenantSettings } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { ROLES } from '@interdomestik/shared-auth';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { issueCashReceiptInput } from './payment-facts-input';
import { recordSaleInTx } from './record-sale';
import { sessionPrincipal } from './sale-authority';
import { recordSaleInputSchema } from './sale-input';

export const collectOfficeCashInputSchema = z.strictObject({
  sale: recordSaleInputSchema.extend({ channel: z.literal('cash') }),
  ...issueCashReceiptInput.pick({ fiscalSeries: true, fiscalNumber: true }).shape,
});
type CashSale = z.output<typeof collectOfficeCashInputSchema>;
type OfficeCashCollectionResult =
  | ReturnType<typeof receiptResult>
  | Extract<Awaited<ReturnType<typeof recordSaleInTx>>, { ok: false }>;
type Payment = typeof membershipPayments.$inferSelect;
type Scope = { tenantId: string; userId: string; officeId: string };

const documentPolicy = z.strictObject({
  type: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/u),
  version: z.number().int().min(1).max(2_147_483_647),
});
const defaultDocument = { type: 'internal_receipt', version: 1 };

class ReceiptRefusal extends Error {}

async function readDocumentPolicy(tx: TenantTransaction, tenantId: string) {
  const [setting] = await tx
    .select({ value: tenantSettings.value })
    .from(tenantSettings)
    .where(
      withTenant(
        tenantId,
        tenantSettings.tenantId,
        and(eq(tenantSettings.category, 'billing'), eq(tenantSettings.key, 'office_cash_document'))
      )
    )
    .for('share');
  if (!setting) return defaultDocument;
  const parsed = documentPolicy.safeParse(setting.value);
  if (!parsed.success) throw new ReceiptRefusal('Invalid cash document policy');
  return parsed.data;
}

function receiptResult(payment: Payment, scope: Scope, input: CashSale) {
  if (
    payment.issuerId !== scope.userId ||
    payment.officeId !== scope.officeId ||
    payment.channel !== 'cash' ||
    payment.fiscalSeries !== input.fiscalSeries ||
    payment.fiscalNumber !== input.fiscalNumber
  )
    throw new ReceiptRefusal('Cash receipt differs from the recorded request');
  return {
    ok: true,
    receipt: {
      id: payment.id,
      saleId: payment.saleId,
      documentSeries: payment.series,
      documentNumber: payment.number,
      issuedAt: payment.issuedAt,
    },
  } as const;
}

async function collect(
  tx: TenantTransaction,
  authority: TenantAuthority,
  scope: Scope,
  input: CashSale
) {
  const { tenantId, userId, officeId } = scope;
  const result = await recordSaleInTx(tx, authority, input.sale, { id: userId, tenantId });
  if (!result.ok) return result;
  const { sale } = result;
  if (sale.soldBy !== userId || sale.branchId !== officeId || sale.voidedAt !== null)
    throw new ReceiptRefusal('The sale is not an active collection in this office');

  const lookup = withTenant(
    tenantId,
    membershipPayments.tenantId,
    eq(membershipPayments.saleId, sale.id)
  );
  const [existing] = await tx.select().from(membershipPayments).where(lookup);
  if (existing) return receiptResult(existing, scope, input);

  await assertNewSalesOpen(tx, tenantId);
  const document = await readDocumentPolicy(tx, tenantId);
  const [written] = await tx.execute<{ id: string }>(sql`
    insert into public.membership_payments (
      id, tenant_id, legal_entity_id, sale_id, channel, amount_mkd_minor, issuer_id,
      document_type, document_version, document_series, document_number, office_id,
      fiscal_series, fiscal_number
    ) values (
      ${sale.id}, ${tenantId}, ${sale.legalEntityId}, ${sale.id}, 'cash',
      ${sale.amountMkdMinor.toString()}::bigint, ${userId}, ${document.type}, ${document.version},
      'OFFICE', ${sale.id}, ${officeId}, ${input.fiscalSeries}, ${input.fiscalNumber}
    ) on conflict do nothing returning id
  `);
  const [payment] = await tx.select().from(membershipPayments).where(lookup);
  if (!payment) throw new ReceiptRefusal('Cash document number is already recorded');
  if (!written) return receiptResult(payment, scope, input);

  await tx.insert(auditLog).values({
    id: `membership.cash_collected:${payment.id}`,
    tenantId,
    actorId: userId,
    actorRole: ROLES.staff,
    action: 'membership.cash_collected',
    entityType: 'membership_payment',
    entityId: payment.id,
    metadata: { officeId, saleId: sale.id },
  });
  return receiptResult(payment, scope, input);
}

/** Atomically records an individually priced sale and its office cash receipt. */
export async function collectOfficeCash(
  authority: TenantAuthority,
  input: unknown
): Promise<OfficeCashCollectionResult> {
  const principal = sessionPrincipal(authority, [ROLES.staff]);
  if (!principal?.branchId) return { ok: false, code: 'forbidden' } as const;
  const request = collectOfficeCashInputSchema.safeParse(input);
  if (!request.success) return { ok: false, code: 'invalid' } as const;
  const scope = {
    tenantId: principal.tenantId,
    userId: principal.userId,
    officeId: principal.branchId,
  };
  try {
    return await withPrincipalTenantContext(authority, tx =>
      collect(tx, authority, scope, request.data)
    );
  } catch (error) {
    if (error instanceof ReceiptRefusal) return { ok: false, code: 'conflict' } as const;
    if (error instanceof SalesClosedError) return { ok: false, code: 'CLOSED' } as const;
    throw error;
  }
}
