import type { TenantTransaction } from '@interdomestik/database';
import { resolveRecipientLocale } from './recipient-locale';
import { enqueueStrictInboxNotification } from './notification-deliveries/in-app';

// Restricted copy on both channels. No free text, payment amount or lead identity.
const paymentCopy = {
  sq: [
    'Nevojiten informacione shtesë për pagesën',
    'Hapni listën e klientëve për të parë kërkesën.',
  ],
  en: ['More payment information needed', 'Open your leads to review the request.'],
  de: [
    'Weitere Zahlungsinformationen benötigt',
    'Öffnen Sie Ihre Kontakte, um die Anfrage zu prüfen.',
  ],
  mk: [
    'Потребни се дополнителни информации за плаќањето',
    'Отворете ја листата на клиенти за да го видите барањето.',
  ],
  sr: [
    'Potrebne su dodatne informacije o uplati',
    'Otvorite listu klijenata da biste pregledali zahtev.',
  ],
} as const;

export async function enqueuePaymentNotice(
  tx: TenantTransaction,
  recipient: { id: string; tenantId: string; userId: string }
) {
  const { id, tenantId, userId } = recipient;
  const [title, content] = paymentCopy[await resolveRecipientLocale(tx, tenantId, userId)];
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

export async function paymentMail(tx: TenantTransaction, tenantId: string, userId: string) {
  const [subject, text] = paymentCopy[await resolveRecipientLocale(tx, tenantId, userId)];
  return {
    subject,
    text,
    html:
      '<p>' +
      text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') +
      '</p>',
  };
}
