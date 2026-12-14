import type { TenantTransaction } from '@interdomestik/database';
import { resolveRecipientLocale } from './recipient-locale';
import { enqueueStrictInboxNotification } from './notification-deliveries/in-app';

// Restricted copy on both channels. No free text, payment amount or lead identity.
export type PaymentCopy = Readonly<
  Record<Awaited<ReturnType<typeof resolveRecipientLocale>>, { title: string; content: string }>
>;

export async function enqueuePaymentNotice(
  tx: TenantTransaction,
  recipient: { id: string; tenantId: string; userId: string },
  copy: PaymentCopy
) {
  const { id, tenantId, userId } = recipient;
  const { title, content } = copy[await resolveRecipientLocale(tx, tenantId, userId)];
  await enqueueStrictInboxNotification(tx, {
    id,
    tenantId,
    userId,
    title,
    content,
    actionUrl: '/agent/leads',
    type: 'payment_verification_update',
    previewRestricted: true,
  });
  return id;
}

export async function paymentMail(
  tx: TenantTransaction,
  tenantId: string,
  userId: string,
  copy: PaymentCopy
) {
  const { title: subject, content: text } =
    copy[await resolveRecipientLocale(tx, tenantId, userId)];
  return {
    subject,
    text,
    html:
      '<p>' +
      text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') +
      '</p>',
  };
}
