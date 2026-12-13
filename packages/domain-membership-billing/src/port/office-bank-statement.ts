import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { auditLog, membershipBankStatementItems } from '@interdomestik/database/schema';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { ROLES } from '@interdomestik/shared-auth';
import { and, DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { sessionPrincipal, type SalePrincipal } from './sale-authority';
import { preservableText } from './sale-input';

const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$/u);
const common = {
  bankTransactionId: reference,
  bookedOn: z.iso.date().refine(day => !day.startsWith('0000-')),
};
const statementRequest = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('credit'),
    ...common,
    legalEntityId: preservableText.max(255),
    accountRef: reference,
    amountMkdMinor: z.bigint().gt(0n).lte(9_223_372_036_854_775_807n),
    payerName: preservableText.trim().min(1).max(160),
    transferReference: reference,
  }),
  z.strictObject({ kind: z.literal('reversal'), ...common, originalItemId: z.uuid() }),
]);

type Item = typeof membershipBankStatementItems.$inferSelect;
type Statement = Omit<Item, 'id' | 'tenantId' | 'recorderId' | 'recordedAt'>;
type Request = z.output<typeof statementRequest>;
const denied = { ok: false, code: 'not_found' } as const;
const conflict = { ok: false, code: 'conflict' } as const;

async function statementFacts(
  tx: TenantTransaction,
  tenantId: string,
  request: Request
): Promise<Statement | null> {
  const { bankTransactionId, bookedOn } = request;
  if (request.kind === 'credit')
    return {
      bankTransactionId,
      bookedOn,
      legalEntityId: request.legalEntityId,
      accountRef: request.accountRef,
      amount: request.amountMkdMinor,
      payerName: request.payerName,
      transferReference: request.transferReference,
      reversesItemId: null,
    };
  const [original] = await tx
    .select()
    .from(membershipBankStatementItems)
    .where(
      withTenant(
        tenantId,
        membershipBankStatementItems.tenantId,
        eq(membershipBankStatementItems.id, request.originalItemId)
      )
    );
  if (original?.reversesItemId !== null) return null;
  return {
    bankTransactionId,
    bookedOn,
    legalEntityId: original.legalEntityId,
    accountRef: original.accountRef,
    amount: original.amount,
    payerName: original.payerName,
    transferReference: original.transferReference,
    reversesItemId: original.id,
  };
}

function matches(existing: Item, request: Statement, recorder: string) {
  return (
    existing.recorderId === recorder &&
    existing.legalEntityId === request.legalEntityId &&
    existing.bookedOn === request.bookedOn &&
    existing.amount === request.amount &&
    existing.payerName === request.payerName &&
    existing.transferReference === request.transferReference &&
    existing.reversesItemId === request.reversesItemId
  );
}

async function existingStatement(tx: TenantTransaction, actor: SalePrincipal, facts: Statement) {
  const [existing] = await tx
    .select()
    .from(membershipBankStatementItems)
    .where(
      withTenant(
        actor.tenantId,
        membershipBankStatementItems.tenantId,
        and(
          eq(membershipBankStatementItems.accountRef, facts.accountRef),
          eq(membershipBankStatementItems.bankTransactionId, facts.bankTransactionId)
        )
      )
    );
  if (!existing) return null;
  return matches(existing, facts, actor.userId)
    ? ({ ok: true, id: existing.id } as const)
    : conflict;
}

async function saveStatement(tx: TenantTransaction, actor: SalePrincipal, facts: Statement) {
  const { tenantId, userId } = actor;
  const existing = await existingStatement(tx, actor, facts);
  if (existing) return existing;
  const [inserted] = await tx.execute<{ id: string }>(sql`
    insert into public.membership_bank_statement_items (
      tenant_id, legal_entity_id, account_ref, bank_transaction_id, booked_on,
      amount_mkd_minor, payer_name, transfer_reference, recorder_id, reverses_item_id
    ) values (
      ${tenantId}, ${facts.legalEntityId}, ${facts.accountRef}, ${facts.bankTransactionId},
      ${facts.bookedOn}::date, ${facts.amount.toString()}::bigint, ${facts.payerName},
      ${facts.transferReference}, ${userId}, ${facts.reversesItemId}::uuid
    ) on conflict do nothing returning id
  `);
  if (!inserted) return (await existingStatement(tx, actor, facts)) ?? conflict;
  const action = facts.reversesItemId
    ? 'membership.bank_credit_reversed'
    : 'membership.bank_credit_recorded';
  await tx.insert(auditLog).values({
    id: `${action}:${inserted.id}`,
    tenantId,
    actorId: userId,
    actorRole: actor.role,
    action,
    entityType: 'membership_bank_statement_item',
    entityId: inserted.id,
    metadata: { reversesItemId: facts.reversesItemId },
  });
  return { ok: true, id: inserted.id } as const;
}

/** Keep the statement read-back private to finance and return only its opaque row ID. */
export async function recordOfficeBankItem(authority: TenantAuthority, input: unknown) {
  const actor = sessionPrincipal(authority, [ROLES.admin, ROLES.tenant_admin]);
  if (!actor) return denied;
  const request = statementRequest.safeParse(input);
  if (!request.success) return { ok: false, code: 'invalid' } as const;
  try {
    return await withPrincipalTenantContext(authority, async tx => {
      const facts = await statementFacts(tx, actor.tenantId, request.data);
      if (!facts) return denied;
      return saveStatement(tx, actor, facts);
    });
  } catch (error) {
    const databaseError = error instanceof DrizzleQueryError ? error.cause : error;
    if (databaseError instanceof Error && 'code' in databaseError) {
      if (databaseError.code === '42501') return denied;
      if (databaseError.code === '23514' || databaseError.code === '23503')
        return { ok: false, code: 'invalid' } as const;
    }
    // Drizzle query errors may include bound personal data. Report only the operation.
    throw new Error('Office bank statement recording failed');
  }
}
