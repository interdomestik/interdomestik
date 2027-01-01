import { resetMailWaitsForAnswer } from '@/lib/auth/reset-mail-timing';
import {
  readActivationMailBinding,
  readSponsorActivationScope,
  type MailAccount,
} from '@/lib/auth/mail-delivery-binding';
import { sendPasswordResetEmail as sendResetMailNow } from '@interdomestik/domain-communications/email';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import { after } from 'next/server';

export * from '@interdomestik/domain-communications/email';

const resetLifetimeMs = 60 * 60_000;

async function sendActivationReset(
  activation: NonNullable<ReturnType<typeof readActivationMailBinding>>,
  account: MailAccount | null | undefined,
  resetUrl: string
) {
  const { binding } = activation;
  if (
    account?.tenantId !== binding.tenantId ||
    account.subject !== binding.subject ||
    account.email !== binding.email
  ) {
    return;
  }
  const { sendBoundActivationMail } = await import('@/lib/auth/mail-delivery');
  activation.result ??= sendBoundActivationMail(binding, resetUrl, Date.now() + resetLifetimeMs);
  await activation.result;
}

/**
 * Better Auth awaits its reset callback, so this send holds up whoever asked for the reset. Callers
 * that record a result need that. Only the public request, which says so with
 * `withResetMailAfterAnswer`, sends after the answer, like the sign-in code: `after` keeps the
 * request alive on the platform until the send ends, and a failed send is recorded without its
 * content. The callback checks before this call that the mailbox is current (ACQ-2c).
 */
export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  issuance?: {
    account: MailAccount | null;
    event: string;
  }
): Promise<void> {
  const sponsor = readSponsorActivationScope();
  if (sponsor) {
    const account = issuance?.account;
    if (
      !sponsor.closed &&
      performance.now() < sponsor.sendBy &&
      account?.tenantId === sponsor.account.tenantId &&
      account.subject === sponsor.account.subject &&
      account.email === sponsor.account.email &&
      to === account.email
    ) {
      sponsor.result ??= Promise.resolve()
        .then(() => import('@/lib/auth/mail-delivery'))
        .then<NonNullable<typeof sponsor.outcome>>(({ sendSponsorActivationMail }) =>
          sendSponsorActivationMail(sponsor, resetUrl)
        )
        .catch(() => {
          console.error('Sponsor activation callback failed');
          return 'held' as const;
        })
        .then(outcome => (sponsor.outcome = outcome));
      await sponsor.result;
    }
    return;
  }
  const activation = readActivationMailBinding();
  if (activation) {
    await sendActivationReset(activation, issuance?.account, resetUrl);
    return;
  }
  if (!resetMailWaitsForAnswer()) {
    await sendResetMailNow(to, resetUrl);
    return;
  }
  const expiresAt = Date.now() + resetLifetimeMs;
  after(async () => {
    try {
      if (issuance) {
        if (issuance.account?.email !== to) {
          console.error('Auth mail delivery incident', {
            kind: 'password_reset',
            reason: 'binding_missing',
          });
          return;
        }
        const { sendBoundResetMail } = await import('@/lib/auth/mail-delivery');
        await sendBoundResetMail(issuance.account, issuance.event, resetUrl, expiresAt);
        return;
      }
      const result = await sendResetMailNow(to, resetUrl);
      if (!result.success && !result.suppressed)
        reportServerError('Password reset mail not sent', { name: 'DeliveryRefused' });
    } catch (error) {
      reportServerError('Password reset mail not sent', error);
    }
  });
}
