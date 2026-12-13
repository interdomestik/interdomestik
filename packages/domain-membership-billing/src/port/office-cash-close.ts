import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { ROLES } from '@interdomestik/shared-auth';
import { DrizzleQueryError, sql } from 'drizzle-orm';

import {
  closeMembershipOfficeCashInput,
  recordOfficeCashDepositInput,
  verifyOfficeCashDepositInput,
} from './payment-facts-input';
import { sessionPrincipal } from './sale-authority';

const denied = { ok: false, code: 'not_found' } as const;
const invalid = { ok: false, code: 'invalid' } as const;
const conflict = { ok: false, code: 'conflict' } as const;

async function financeTransaction<Result>(
  authority: TenantAuthority,
  write: (tx: TenantTransaction) => Promise<Result>
) {
  if (!sessionPrincipal(authority, [ROLES.admin, ROLES.tenant_admin])) return denied;
  try {
    return await withPrincipalTenantContext(authority, write);
  } catch (error) {
    const cause = error instanceof DrizzleQueryError ? error.cause : error;
    if (cause instanceof Error && 'code' in cause) {
      if (cause.code === '42501') return denied;
      if (cause.code === '23514' || cause.code === '23505') return conflict;
    }
    throw error;
  }
}

async function requestCashOperation<Result extends Record<string, unknown>>(
  tx: TenantTransaction,
  operation: 'deposit' | 'verify' | 'close',
  input: Record<string, unknown>
) {
  const [row] = await tx.execute<{ result: Result }>(sql`
    insert into public.membership_cash_office_requests (tenant_id, actor_id, operation, input)
    values (current_setting('app.current_tenant_id'), current_setting('app.current_actor_id'),
      ${operation}, ${JSON.stringify(input)}::text::jsonb)
    returning result
  `);
  return row.result;
}

export async function recordOfficeCashDeposit(authority: TenantAuthority, input: unknown) {
  const parsed = recordOfficeCashDepositInput.safeParse(input);
  if (!parsed.success) return invalid;
  const request = parsed.data;
  return await financeTransaction(authority, async tx => {
    const facts =
      request.kind === 'reversal'
        ? { slipNumber: request.reversalNumber, reversesId: request.depositId }
        : {
            entity: request.legalEntityId,
            office: request.officeId,
            officeDay: request.businessDate,
            depositedOn: request.depositedOn,
            minor: request.amountMkdMinor.toString(),
            ...(request.kind === 'deposit'
              ? { bank: request.bank, slipNumber: request.slipNumber }
              : { replacesId: request.depositId }),
          };
    const result = await requestCashOperation<{ id: string }>(tx, 'deposit', facts);
    return { ok: true, id: result.id } as const;
  });
}

export async function verifyOfficeCashDeposit(authority: TenantAuthority, input: unknown) {
  const parsed = verifyOfficeCashDepositInput.safeParse(input);
  if (!parsed.success) return invalid;
  return await financeTransaction(authority, async tx => {
    const result = await requestCashOperation<{ id: string }>(tx, 'verify', {
      id: parsed.data.depositId,
    });
    return { ok: true, id: result.id } as const;
  });
}

export async function closeOfficeCash(authority: TenantAuthority, input: unknown) {
  const parsed = closeMembershipOfficeCashInput.safeParse(input);
  if (!parsed.success) return invalid;
  const { legalEntityId, officeId, businessDate, operationKey } = parsed.data;
  return await financeTransaction(authority, async tx => {
    const result = await requestCashOperation<{
      id: string | null;
      state: 'closed' | 'variance' | 'pending_deposit';
      collected_mkd_minor: string;
      deposited_mkd_minor: string;
    }>(tx, 'close', {
      entity: legalEntityId,
      office: officeId,
      officeDay: businessDate,
      operationKey,
    });
    return {
      ok: true,
      id: result.id,
      state: result.state,
      collectedMkdMinor: result.collected_mkd_minor,
      depositedMkdMinor: result.deposited_mkd_minor,
    } as const;
  });
}
