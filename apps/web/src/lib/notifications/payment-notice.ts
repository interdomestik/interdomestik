import type { PaymentCopy } from '@interdomestik/domain-communications/payment-notice';
import de from '@/messages/de/notifications.json';
import en from '@/messages/en/notifications.json';
import mk from '@/messages/mk/notifications.json';
import sq from '@/messages/sq/notifications.json';
import sr from '@/messages/sr/notifications.json';

export const paymentCopy = {
  de: de.notifications.paymentNeedsInfo,
  en: en.notifications.paymentNeedsInfo,
  mk: mk.notifications.paymentNeedsInfo,
  sq: sq.notifications.paymentNeedsInfo,
  sr: sr.notifications.paymentNeedsInfo,
} satisfies PaymentCopy;
