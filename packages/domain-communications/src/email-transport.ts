import { isAutomatedEmail as isAutomated, suppressedEmailResult } from './non-sending-email';
import { z } from 'zod';
import { selectMailRecipients } from './pilot-recipient-limit';
import { automatedSmtpTarget, smtpTransport } from './sign-in-otp-email';
import {
  DeliveryTimeout,
  providerField,
  withDeliveryTimeout,
  type DeliveryFailure,
  type DeliveryOutcome,
} from './delivery-outcome';
import {
  emailTimeoutFailure,
  sendResendOutcome,
  smtpDeliveryFailure,
  transportDeadlineElapsed,
  type EmailDeadlineStop,
} from './email-delivery-outcome';
import type { EmailTemplate } from './email/templates/types';

export function configuredSmtpTarget(automatedCatcher: boolean) {
  if (isAutomated()) return automatedCatcher ? automatedSmtpTarget() : null;
  const host = process.env.SMTP_HOST;
  return host ? { host, port: Number.parseInt(process.env.SMTP_PORT || '1025') } : null;
}

export function getSenderAddress() {
  return (
    process.env.RESEND_FROM_EMAIL ||
    process.env.RESEND_FROM ||
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ||
    'Interdomestik <no-reply@interdomestik.com>'
  );
}

export type EmailTransport = 'smtp' | 'resend';

export function configuredEmailTransports(automatedCatcher = true): EmailTransport[] {
  const transports: EmailTransport[] = [];
  const target = configuredSmtpTarget(automatedCatcher);
  if (target && target !== 'rejected') transports.push('smtp');
  if (!isAutomated() && process.env.RESEND_API_KEY) transports.push('resend');
  return transports;
}

const mailbox = z.email();

function acceptedSmtpRecipient(receipt: unknown, recipient: string): boolean {
  const accepted = providerField(receipt, 'accepted');
  const rejected = providerField(receipt, 'rejected');
  if (!Array.isArray(accepted) || accepted.length !== 1) return false;
  if (!Array.isArray(rejected) || rejected.length !== 0) return false;
  const value: unknown = accepted[0];
  const address = typeof value === 'string' ? value : providerField(value, 'address');
  return address === recipient && mailbox.safeParse(address).success;
}

function handoffStop(at: number, deadline: number, cap: number, canDispatch?: () => boolean) {
  // Setup can span both cutoffs. Once the caller's window has ended, preserve its reason.
  // An unreadable limit (NaN) is no open window.
  const beforeDeadline = at < deadline;
  const beforeCap = at < cap;
  if (!beforeDeadline) return transportDeadlineElapsed;
  if (!beforeCap) return { ...transportDeadlineElapsed, deadlineCause: 'transport' } as const;
  if (canDispatch && !canDispatch()) {
    return { ...transportDeadlineElapsed, deadlineCause: 'scope' } as const;
  }
}

export async function sendEmailOutcome(
  transport: EmailTransport,
  recipient: string,
  rendered: EmailTemplate,
  {
    idempotencyKey,
    timeoutMs,
    automatedCatcher,
    deadlineMs,
    deadlineNow = Date.now,
    canDispatch,
  }: {
    idempotencyKey: string;
    timeoutMs: number;
    automatedCatcher?: boolean;
    deadlineMs?: number;
    deadlineNow?: () => number;
    canDispatch?: () => boolean;
  }
): Promise<DeliveryOutcome<EmailTransport> | EmailDeadlineStop> {
  // Only a caller with its own dispatch check also counts the preparation into the time limit.
  const cap = canDispatch ? deadlineNow() + timeoutMs : Infinity;
  const deadline = deadlineMs ?? Infinity;
  const refusedEntry = () => handoffStop(deadlineNow(), deadline, cap, canDispatch);
  const to = selectMailRecipients(recipient, rendered, automatedCatcher);
  if (!to || typeof to !== 'string') {
    return {
      ok: false,
      retryable: false,
      code: suppressedEmailResult.error,
      detail: suppressedEmailResult.error,
    };
  }

  const { subject, html, text } = rendered;
  const mail = {
    from: getSenderAddress(),
    to,
    subject: subject.replace(/[\r\n]/g, ''),
    html,
    text,
  };
  const unavailable = {
    ok: false,
    retryable: true,
    code: 'email_unconfigured',
    detail: 'email_unconfigured',
  } as const;
  const catcher = automatedCatcher ?? true;
  if (!configuredEmailTransports(catcher).includes(transport)) return unavailable;

  const at = deadlineNow();
  const stop = handoffStop(at, deadline, cap, canDispatch);
  if (stop) return stop;
  const remainingMs = Math.min(deadline, cap) - at;

  try {
    return await withDeliveryTimeout(Math.min(timeoutMs, remainingMs), async signal => {
      if (transport === 'resend') {
        const apiKey = process.env.RESEND_API_KEY;
        return apiKey
          ? sendResendOutcome(apiKey, mail, idempotencyKey, signal, refusedEntry)
          : unavailable;
      }
      const target = configuredSmtpTarget(catcher);
      if (!target || target === 'rejected') return unavailable;
      const client = smtpTransport(target, signal);
      try {
        const entryStop = refusedEntry();
        if (entryStop) return entryStop;
        const receipt = await client.sendMail(mail);
        if (!acceptedSmtpRecipient(receipt, to)) {
          return { ...smtpDeliveryFailure(undefined), retryable: false };
        }
        return { ok: true, transport: 'smtp' };
      } catch (error) {
        signal.throwIfAborted();
        const failure = smtpDeliveryFailure(error);
        console.error({ code: failure.code });
        return failure;
      }
    });
  } catch (error) {
    const failure: DeliveryFailure =
      error instanceof DeliveryTimeout
        ? emailTimeoutFailure(transport)
        : {
            ok: false,
            retryable: true,
            code: 'email_failed',
            detail: transport,
          };
    console.error({ code: failure.code });
    return failure;
  }
}
