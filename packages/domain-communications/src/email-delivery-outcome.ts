import { z } from 'zod';
import type { EmailTemplate } from './email/templates/types';
import type { DeliveryFailure, DeliveryOutcome } from './delivery-outcome';
import { providerField, providerStatus } from './delivery-outcome';

type Mail = EmailTemplate & { from: string; to: string | string[] };

const SMTP_AUTH_CODES = new Set(['EAUTH', 'ENOAUTH', 'EOAUTH2']);
const SMTP_UNREACHABLE_CODES = new Set(['EDNS', 'ETLS', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);
const SMTP_NETWORK_CODES = new Set(['ECONNECTION', 'ESOCKET', 'ECONNRESET', 'EPIPE', 'EMESSAGE']);
const SMTP_PRE_ACCEPTANCE_COMMANDS =
  /^(?:EHLO|HELO|LHLO|STARTTLS|AUTH|MAIL FROM|RCPT TO)(?:[ :]|$)/;
const SMTP_ENVELOPE_COMMANDS = /^(?:MAIL FROM|RCPT TO)(?:[ :]|$)/;

export function smtpDeliveryFailure(error: unknown): DeliveryFailure {
  const code = providerField(error, 'code');
  const command = providerField(error, 'command');
  const syscall = providerField(error, 'syscall');
  const status = providerStatus(providerField(error, 'responseCode'));
  if (code === 'ETIMEDOUT' || providerField(error, 'errno') === 'ETIMEDOUT') {
    return emailTimeoutFailure('smtp');
  }
  const smtpCode = typeof code === 'string' ? code : '';
  const reportedCode = isKnownSmtpCode(smtpCode) ? smtpCode : undefined;
  const smtpCommand = typeof command === 'string' ? command : '';
  const failureCode = smtpFailureCode(smtpCode, smtpCommand, syscall, status);

  return {
    ok: false,
    retryable: failureCode === 'smtp_ambiguous' || status === undefined || status < 500,
    code: failureCode,
    detail: ['smtp', reportedCode, status].filter(value => value !== undefined).join(' '),
  };
}

function isKnownSmtpCode(code: string) {
  return (
    code === 'EENVELOPE' ||
    SMTP_AUTH_CODES.has(code) ||
    SMTP_UNREACHABLE_CODES.has(code) ||
    SMTP_NETWORK_CODES.has(code)
  );
}

function smtpFailureCode(
  code: string,
  command: string,
  syscall: unknown,
  status: number | undefined
) {
  if (/^DATA\b/.test(command) || (code === 'EENVELOPE' && !SMTP_ENVELOPE_COMMANDS.test(command))) {
    return 'smtp_ambiguous';
  }
  if (
    status !== undefined &&
    status >= 400 &&
    (SMTP_PRE_ACCEPTANCE_COMMANDS.test(command) || SMTP_AUTH_CODES.has(code))
  ) {
    return 'smtp_pre_acceptance';
  }
  // Nodemailer also reports CONN for a socket error or close after DATA.
  if (syscall === 'connect' || SMTP_UNREACHABLE_CODES.has(code)) return 'smtp_unreachable';
  if (SMTP_AUTH_CODES.has(code)) return 'email_unconfigured';
  return 'smtp_ambiguous';
}

export function emailTimeoutFailure(transport?: 'smtp' | 'resend'): DeliveryFailure {
  return {
    ok: false,
    retryable: true,
    code: 'timeout',
    detail: transport ? `${transport} timeout` : 'email timeout',
  };
}

const RESEND_PRE_ACCEPTANCE_STATUSES = new Set([400, 401, 403, 422, 429]);
const RESEND_RETRYABLE_STATUSES = new Set([408, 409, 429]);
const RESEND_PRE_REQUEST_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
]);
const resendReceipt = z.object({ id: z.string().trim().min(1) });
const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

function resendUnknown(): DeliveryFailure {
  return {
    ok: false,
    retryable: true,
    code: 'resend_unknown',
    detail: 'resend',
  };
}

export const transportDeadlineElapsed = {
  ok: false,
  retryable: false,
  code: 'transport_deadline_elapsed',
  detail: 'transport_deadline_elapsed',
} as const satisfies DeliveryFailure;

export type EmailDeadlineStop = typeof transportDeadlineElapsed & {
  deadlineCause: 'transport' | 'scope';
};

export async function sendResendOutcome(
  apiKey: string,
  mail: Mail,
  idempotencyKey: string,
  signal: AbortSignal,
  refusedEntry: () => typeof transportDeadlineElapsed | EmailDeadlineStop | undefined
): Promise<DeliveryOutcome<'resend'> | EmailDeadlineStop> {
  // The SDK replaces connection failures with application_error, losing the cause.
  const request: RequestInit = {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ ...mail, to: Array.isArray(mail.to) ? mail.to : [mail.to] }),
    signal,
    redirect: 'error',
  };
  let response: Response;
  try {
    const stop = refusedEntry();
    if (stop) return stop;
    response = await fetch(RESEND_EMAILS_URL, request);
  } catch (error) {
    signal.throwIfAborted();
    const failure = resendFetchFailure(error);
    console.error({ code: failure.code });
    return failure;
  }
  try {
    if (!response.ok) return resendHttpFailure(response.status);
    if (resendReceipt.safeParse(await response.json()).success) {
      return { ok: true, transport: 'resend' };
    }
  } catch {
    return resendUnknown();
  }
  return resendUnknown();
}

function resendHttpFailure(status: number): DeliveryFailure {
  return {
    ok: false,
    retryable: status >= 500 || RESEND_RETRYABLE_STATUSES.has(status),
    code: RESEND_PRE_ACCEPTANCE_STATUSES.has(status) ? 'resend_rejected' : 'resend_ambiguous',
    detail: `resend ${status}`,
  };
}

function resendFetchFailure(error: unknown): DeliveryFailure {
  const code = providerField(providerField(error, 'cause'), 'code');
  if (typeof code !== 'string' || !RESEND_PRE_REQUEST_CODES.has(code)) return resendUnknown();
  return { ok: false, retryable: true, code: 'resend_pre_acceptance', detail: `resend ${code}` };
}
