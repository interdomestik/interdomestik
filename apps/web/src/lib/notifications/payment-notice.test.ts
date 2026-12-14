import type { TenantTransaction } from '@interdomestik/database';
import {
  enqueuePaymentNotice,
  paymentMail,
} from '@interdomestik/domain-communications/payment-notice';
import { describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import { paymentCopy } from './payment-notice';

const catalogues = import.meta.glob<typeof import('../../messages/en/notifications.json')>(
  '../../messages/*/notifications.json',
  { eager: true, import: 'default' }
);
const recipient = { id: 'notice', tenantId: 'tenant', userId: 'agent' };

describe('payment notice', () => {
  it.each(LOCALES)(
    'uses the stored %s catalogue for the restricted inbox and email',
    async locale => {
      const { title, content } =
        catalogues[`../../messages/${locale}/notifications.json`].notifications.paymentNeedsInfo;
      const returning = () => Promise.resolve([{ id: recipient.id }]);
      const values = vi
        .fn()
        .mockReturnValue({ returning, onConflictDoNothing: () => ({ returning }) });
      const tx = {
        select: () => ({ from: () => ({ where: () => Promise.resolve([{ locale }]) }) }),
        insert: () => ({ values }),
      } as unknown as TenantTransaction;

      await expect(enqueuePaymentNotice(tx, recipient, paymentCopy)).resolves.toBe(recipient.id);
      expect(values.mock.calls).toEqual([
        [
          [
            {
              ...recipient,
              title,
              content,
              actionUrl: '/agent/leads',
              type: 'payment_verification_update',
            },
          ],
        ],
        [{ notificationId: recipient.id, tenantId: recipient.tenantId, restricted: true }],
      ]);
      await expect(
        paymentMail(tx, recipient.tenantId, recipient.userId, paymentCopy)
      ).resolves.toEqual({
        subject: title,
        text: content,
        html: `<p>${content}</p>`,
      });
    }
  );
});
