import { sendPasswordResetEmail as sendResetMailNow } from '@interdomestik/domain-communications/email';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import { after } from 'next/server';

export * from '@interdomestik/domain-communications/email';

/**
 * Sends the reset mail after the answer, like the sign-in code: `after` keeps the request alive on
 * the platform until the send ends. Better Auth awaits its reset callback, so a send inside it would
 * make the answer for a known address wait for the mail provider. The callback still checks before
 * this call that the mailbox is current (ACQ-2c). A send that fails is recorded without its content.
 */
export function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  after(async () => {
    try {
      const result = await sendResetMailNow(to, resetUrl);
      if (!result.success && !result.suppressed)
        reportServerError('Password reset mail not sent', { name: 'DeliveryRefused' });
    } catch (error) {
      reportServerError('Password reset mail not sent', error);
    }
  });
  return Promise.resolve();
}
