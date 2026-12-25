import { resetMailWaitsForAnswer } from '@/lib/auth/reset-mail-timing';
import { sendPasswordResetEmail as sendResetMailNow } from '@interdomestik/domain-communications/email';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import { after } from 'next/server';

export * from '@interdomestik/domain-communications/email';

/**
 * Better Auth awaits its reset callback, so this send holds up whoever asked for the reset. Callers
 * that record a result need that. Only the public request, which says so with
 * `withResetMailAfterAnswer`, sends after the answer, like the sign-in code: `after` keeps the
 * request alive on the platform until the send ends, and a failed send is recorded without its
 * content. The callback checks before this call that the mailbox is current (ACQ-2c).
 */
export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  if (!resetMailWaitsForAnswer()) {
    await sendResetMailNow(to, resetUrl);
    return;
  }
  after(async () => {
    try {
      const result = await sendResetMailNow(to, resetUrl);
      if (!result.success && !result.suppressed)
        reportServerError('Password reset mail not sent', { name: 'DeliveryRefused' });
    } catch (error) {
      reportServerError('Password reset mail not sent', error);
    }
  });
}
