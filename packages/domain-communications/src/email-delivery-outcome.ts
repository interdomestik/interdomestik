import { z } from 'zod';
import type { EmailTemplate } from './email/templates/types';
import type { DeliveryFailure, DeliveryOutcome } from './delivery-outcome';
import { providerField, providerStatus } from './delivery-outcome';

type Mail = EmailTemplate & { from: string; to: string | string[] };

const SMTP_PRE_ACCEPTANCE_CODES = new Set([
  'EAUTH',
  'ENOAUTH',
  'EOAUTH2',
  'EDNS',
  'ETLS',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
]);
const SMTP_NETWORK_CODES = new Set(['ECONNECTION', 'ESOCKET', 'ECONNRESET', 'EPIPE', 'EMESSAGE']);
const SMTP_PRE_ACCEPTANCE_COMMANDS =
  /^(?:EHLO|HELO|LHLO|STARTTLS|AUTH|MAIL FROM|RCPT TO)(?:[ :]|$)/;

export function smtpDeliveryFailure(error: unknown): DeliveryFailure {
  const code = providerField(error, 'code');
  const command = providerField(error, 'command');
  const syscall = providerField(error, 'syscall');
  const status = providerStatus(providerField(error, 'responseCode'));
  if (code === 'ETIMEDOUT' || providerField(error, 'errno') === 'ETIMEDOUT') {
    return emailTimeoutFailure('smtp');
  }
  const reportedCode =
    typeof code === 'string' &&
    (code === 'EENVELOPE' || SMTP_PRE_ACCEPTANCE_CODES.has(code) || SMTP_NETWORK_CODES.has(code))
      ? code
      : undefined;
  const smtpCommand = typeof command === 'string' ? command : '';
  // Nodemailer also reports CONN for a socket error or close after DATA.
  const beforeAcceptance = isBeforeSmtpAcceptance(code, smtpCommand, syscall);

  return {
    ok: false,
    retryable: !beforeAcceptance || status === undefined || status < 500,
    code: beforeAcceptance ? 'smtp_pre_acceptance' : 'smtp_ambiguous',
    detail: ['smtp', reportedCode, status].filter(value => value !== undefined).join(' '),
  };
}

function isBeforeSmtpAcceptance(code: unknown, command: string, syscall: unknown) {
  if (code === 'EENVELOPE') return /^(?:MAIL FROM|RCPT TO)(?:[ :]|$)/.test(command);
  if (/^DATA\b/.test(command)) return false;
  return (
    syscall === 'connect' ||
    SMTP_PRE_ACCEPTANCE_COMMANDS.test(command) ||
    (typeof code === 'string' && SMTP_PRE_ACCEPTANCE_CODES.has(code))
  );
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

export async function sendResendOutcome(
  apiKey: string,
  mail: Mail,
  idempotencyKey: string,
  signal: AbortSignal
): Promise<DeliveryOutcome<'resend'>> {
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
    retryable: status >= 500 || [408, 409, 429].includes(status),
    code: RESEND_PRE_ACCEPTANCE_STATUSES.has(status) ? 'resend_rejected' : 'resend_ambiguous',
    detail: `resend ${status}`,
  };
}

function resendFetchFailure(error: unknown): DeliveryFailure {
  const code = providerField(providerField(error, 'cause'), 'code');
  if (typeof code !== 'string' || !RESEND_PRE_REQUEST_CODES.has(code)) return resendUnknown();
  return { ok: false, retryable: true, code: 'resend_pre_acceptance', detail: `resend ${code}` };
}
