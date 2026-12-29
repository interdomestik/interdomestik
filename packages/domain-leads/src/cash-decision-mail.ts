import { createHash } from 'node:crypto';
import type { TenantTransaction } from '@interdomestik/database';
import { memberLeads as leads, user } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import {
  type authorizeDeliveryOutcome,
  readDeliveryOutcome,
  reserveDeliveryOutcome,
} from '@interdomestik/domain-communications/notification-deliveries';
import { paymentMail, type PaymentCopy } from '@interdomestik/domain-communications/payment-notice';
import { renderPaymentVerificationEmail } from '@interdomestik/domain-communications/email/templates';
import { resolveRecipientLocale } from '@interdomestik/domain-communications/recipient-locale';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Decision } from './cash-decision-state';

type Agent = { branchId: string; agentId: string; leadId: string };
type CashMailIdentity = { id: string; kind: 'cash_needs_info' | 'cash_rejected'; channel: 'email' };
type RejectionCopy = Pick<
  Parameters<typeof renderPaymentVerificationEmail>[0],
  'leadName' | 'amount' | 'currency' | 'note'
>;

type Reservation = Parameters<typeof authorizeDeliveryOutcome>[1];
const bindings = new WeakMap<Reservation, { authority: TenantAuthority; target: Agent }>();
const mailbox = z.email();

export function cashMailIdentity(
  tenantId: string,
  receiptId: string,
  decision: Decision['decision']
): CashMailIdentity | undefined {
  if (decision === 'approve') return undefined;
  const kind = decision === 'reject' ? 'cash_rejected' : 'cash_needs_info';
  const digest = createHash('sha256')
    .update(JSON.stringify(['cash-mail/v1', tenantId, receiptId, kind]))
    .digest('hex');
  const id = [
    digest.slice(0, 8),
    digest.slice(8, 12),
    `8${digest.slice(13, 16)}`,
    `8${digest.slice(17, 20)}`,
    digest.slice(20, 32),
  ].join('-');
  return { id, kind, channel: 'email' };
}

export async function readCashMailOutcome(
  tx: TenantTransaction,
  identity: CashMailIdentity | undefined
) {
  if (identity) return await readDeliveryOutcome(tx, identity.id);
}

export async function reserveCashMail(
  tx: TenantTransaction,
  authority: TenantAuthority,
  identity: CashMailIdentity,
  target: Agent
) {
  const result = await reserveDeliveryOutcome(tx, identity);
  if (!result.inserted) return undefined;
  const { reservation } = result;
  bindings.set(reservation, { authority, target });
  return reservation;
}

export async function readAgent(tx: TenantTransaction, tenantId: string, target: Agent) {
  const [agent] = await tx
    .select({ email: user.email, verified: user.emailVerified })
    .from(user)
    .where(
      and(
        eq(user.tenantId, tenantId),
        eq(user.id, target.agentId),
        eq(user.branchId, target.branchId),
        eq(user.role, 'agent'),
        eq(user.tenantClassificationPending, false)
      )
    )
    .for('share');
  return agent;
}

type CashMailbox =
  | { cause: 'recipient_ineligible' | 'preparation_failed' }
  | { email: string; template: Awaited<ReturnType<typeof paymentMail>> };

export async function readPaymentMailbox(
  tx: TenantTransaction,
  authority: TenantAuthority,
  reservation: Reservation,
  copy: PaymentCopy,
  rejection?: RejectionCopy
): Promise<CashMailbox> {
  const bound = bindings.get(reservation);
  if (bound?.authority !== authority) return { cause: 'recipient_ineligible' } as const;
  const { target } = bound;
  const { tenantId } = readTenantAuthority(authority);
  const [assigned] = await tx
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.tenantId, tenantId),
        eq(leads.id, target.leadId),
        eq(leads.agentId, target.agentId),
        eq(leads.branchId, target.branchId)
      )
    )
    .for('share');
  if (!assigned) return { cause: 'recipient_ineligible' } as const;
  const agent = await readAgent(tx, tenantId, target);
  if (!agent?.verified || !mailbox.safeParse(agent.email).success)
    return { cause: 'recipient_ineligible' } as const;
  if (reservation.kind === 'cash_rejected' && !rejection)
    return { cause: 'preparation_failed' } as const;
  const template = await renderCashMail(tx, tenantId, target.agentId, copy, rejection);
  return { email: agent.email, template };
}

async function renderCashMail(
  tx: TenantTransaction,
  tenantId: string,
  agentId: string,
  copy: PaymentCopy,
  rejection?: RejectionCopy
) {
  if (!rejection) {
    try {
      return await paymentMail(tx, tenantId, agentId, copy);
    } catch (error) {
      return localeUnavailable(error);
    }
  }
  let locale: Awaited<ReturnType<typeof resolveRecipientLocale>>;
  try {
    locale = await resolveRecipientLocale(tx, tenantId, agentId);
  } catch (error) {
    return localeUnavailable(error);
  }
  return renderPaymentVerificationEmail({
    ...rejection,
    status: 'rejected',
    link: '/agent/leads',
    locale,
  });
}

export class CashMailLocaleError extends Error {
  constructor(cause: unknown) {
    super('Cash mail locale unavailable', { cause });
  }
}

function localeUnavailable(error: unknown): never {
  // Let the transaction roll back before recording the locale failure.
  throw new CashMailLocaleError(error);
}
