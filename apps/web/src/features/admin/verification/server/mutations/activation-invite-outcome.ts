import { authMailId } from '@/lib/auth/mail-delivery';
import {
  registerActivationMailBinding,
  type ActivationBinding,
  type MailAccount,
} from '@/lib/auth/mail-delivery-binding';
import {
  hasHeldActivationInvite as hasHeldLeadInvite,
  reserveActivationInvite as reserveLeadInvite,
  reserveConversionInvite as reserveLeadConversionInvite,
} from '@interdomestik/domain-leads/activation-invite-outcome';

export { RESEND_ACTIVATION_INVITE_ACTION } from '@interdomestik/domain-leads/activation-invite-outcome';

const conversionEvent = 'conversion';

export async function reserveActivationInvite(
  tx: Parameters<typeof reserveLeadInvite>[0],
  account: MailAccount,
  event: string
): Promise<ActivationBinding | undefined> {
  const id = authMailId(account.tenantId, 'activation', event, account.subject);
  const reservation = await reserveLeadInvite(tx, id);
  if (reservation) return registerActivationMailBinding(account, id, reservation);
}

export function hasHeldActivationInvite(
  tx: Parameters<typeof hasHeldLeadInvite>[0],
  tenantId: string,
  memberId: string
) {
  const id = authMailId(tenantId, 'activation', conversionEvent, memberId);
  return hasHeldLeadInvite(tx, memberId, id);
}

export async function reserveConversionInvite(
  authority: Parameters<typeof reserveLeadConversionInvite>[0],
  attemptId: string,
  account: MailAccount
) {
  const { tenantId, subject: memberId } = account;
  const id = authMailId(tenantId, 'activation', conversionEvent, memberId);
  const reservation = await reserveLeadConversionInvite(authority, {
    attemptId,
    tenantId,
    memberId,
    outcomeId: id,
  });
  if (reservation) return registerActivationMailBinding(account, id, reservation);
}
