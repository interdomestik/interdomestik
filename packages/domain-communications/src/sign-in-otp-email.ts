import type { EmailTemplate } from './email/templates/types';
import { suppressedEmailResult, type EmailRecipients } from './non-sending-email';
import { selectMailRecipients } from './pilot-recipient-limit';
export { automatedSmtpTarget } from './non-sending-email';
import { createConnection } from 'node:net';
import * as nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import type { Resend } from 'resend';

export const SIGN_IN_OTP_LOCALES = ['sq', 'en', 'sr', 'mk', 'de'] as const;

export type SignInOtpLocale = (typeof SIGN_IN_OTP_LOCALES)[number];
export type EmailTelemetryPolicy = 'content-free';

type EmailDeliveryEvent = Readonly<{
  provider: 'mock' | 'smtp' | 'resend' | 'none';
  outcome: 'sent' | 'failed' | 'fallback' | 'unavailable';
  category?: 'client_initialization' | 'delivery' | 'missing_provider';
}>;
type EmailProvider = EmailDeliveryEvent['provider'];
type DefaultLog = () => void;

export type EmailTelemetry = Readonly<{
  contentFree: boolean;
  sent: (provider: EmailProvider, defaultLog?: DefaultLog) => void;
  failed: (
    provider: EmailProvider,
    category: NonNullable<EmailDeliveryEvent['category']>,
    defaultLog?: DefaultLog
  ) => void;
  fallback: (provider: EmailProvider, defaultLog?: DefaultLog) => void;
  unavailable: (provider: EmailProvider, defaultLog?: DefaultLog) => void;
}>;
export type EmailResult =
  | { success: true; id: string; suppressed?: false }
  | { success: false; error: string; suppressed?: false }
  | typeof suppressedEmailResult;
export type EmailSendOptions = {
  attachments?: { filename: string; content: Buffer | string }[];
  automatedCatcher?: boolean;
  idempotencyKey?: string;
  telemetryPolicy?: EmailTelemetryPolicy;
  canDispatch?: () => boolean;
};

type SignInOtpCopy = Readonly<{
  subject: string;
  body: string;
}>;

const COPY: Record<SignInOtpLocale, SignInOtpCopy> = {
  sq: {
    subject: 'Kodi juaj për konfirmimin e email-it',
    body: 'Përdoreni kodin me 6 shifra për të konfirmuar email-in dhe për të vazhduar. Vlen 5 minuta; vlen vetëm kodi më i ri. Nuk konfirmon pagesë, anëtarësi aktive, kërkesë për dëm apo rast të pranuar.',
  },
  en: {
    subject: 'Your email confirmation code',
    body: 'Use the 6-digit code to confirm your email and continue. It expires in 5 minutes; only the newest code works. It does not confirm payment, active membership, a claim, or an accepted case.',
  },
  sr: {
    subject: 'Kod za potvrdu e-adrese',
    body: 'Upotrebite kod od 6 cifara da potvrdite e-adresu i nastavite. Važi 5 minuta; važi samo najnoviji kod. Ne potvrđuje uplatu, aktivno članstvo, zahtev niti prihvaćen predmet.',
  },
  mk: {
    subject: 'Код за потврда на е-поштата',
    body: 'Користете го 6-цифрениот код за да ја потврдите е-поштата и да продолжите. Важи 5 минути; важи само најновиот код. Не потврдува плаќање, активно членство, барање за надомест или прифатен случај.',
  },
  de: {
    subject: 'Ihr Code zur Bestätigung Ihrer E-Mail-Adresse',
    body: 'Verwenden Sie den 6-stelligen Code, um Ihre E-Mail-Adresse zu bestätigen und fortzufahren. Er ist 5 Minuten gültig; nur der neueste Code funktioniert. Er bestätigt weder eine Zahlung noch eine aktive Mitgliedschaft, einen Schadensfall oder einen angenommenen Fall.',
  },
};

export function createEmailTelemetry(policy?: EmailTelemetryPolicy): EmailTelemetry {
  const contentFree = policy === 'content-free';
  const emit = (
    level: 'log' | 'warn' | 'error',
    event: EmailDeliveryEvent,
    defaultLog?: DefaultLog
  ) => {
    if (contentFree) console[level]('[EmailDelivery]', event);
    else defaultLog?.();
  };

  return {
    contentFree,
    sent: (provider, defaultLog) => emit('log', { provider, outcome: 'sent' }, defaultLog),
    failed: (provider, category, defaultLog) =>
      emit('error', { provider, outcome: 'failed', category }, defaultLog),
    fallback: (provider, defaultLog) =>
      emit('warn', { provider, outcome: 'fallback', category: 'delivery' }, defaultLog),
    unavailable: (provider, defaultLog) =>
      emit('warn', { provider, outcome: 'unavailable', category: 'missing_provider' }, defaultLog),
  };
}

export async function sendViaResend(
  client: Resend,
  from: string,
  recipients: EmailRecipients,
  template: EmailTemplate,
  options: EmailSendOptions,
  telemetry: EmailTelemetry
): Promise<EmailResult> {
  const to = selectMailRecipients(recipients, template);
  if (!to) return suppressedEmailResult;
  const fail = (error: unknown, fallback: string): EmailResult => {
    telemetry.failed('resend', 'delivery', () => console.error('Resend error:', error));
    const providerError = error instanceof Error ? error.message : fallback;
    return {
      success: false,
      error: telemetry.contentFree ? 'email_provider_failed' : providerError,
    };
  };
  try {
    if (options.canDispatch?.() === false) {
      return { success: false, error: 'email_dispatch_blocked' };
    }
    const response = await client.emails.send(
      {
        from,
        to,
        subject: template.subject,
        html: template.html,
        text: template.text,
        attachments: options.attachments,
      },
      options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : undefined
    );
    if (response.error) return fail(response.error, 'Email delivery failed');
    if (!response.data?.id) {
      return fail('No email ID returned from Resend', 'No email ID returned from Resend');
    }
    telemetry.sent('resend');
    return { success: true, id: response.data.id };
  } catch (error) {
    return fail(error, 'Email delivery failed');
  }
}

export function normalizeSignInOtpLocale(value: unknown): SignInOtpLocale {
  return typeof value === 'string' && SIGN_IN_OTP_LOCALES.includes(value as SignInOtpLocale)
    ? (value as SignInOtpLocale)
    : 'en';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderSignInOtpEmail(otp: string, locale: SignInOtpLocale) {
  const copy = COPY[locale];
  const safeOtp = escapeHtml(otp);

  return {
    subject: copy.subject,
    html: [
      '<div style="font-family: sans-serif; padding: 20px; color: #0f172a;">',
      `<h2 style="margin: 0 0 16px;">${copy.subject}</h2>`,
      `<p style="margin: 0 0 16px;">${copy.body}</p>`,
      `<div style="font-size: 32px; font-weight: 700; letter-spacing: 0.24em; margin: 24px 0; color: #0f172a;">${safeOtp}</div>`,
      '</div>',
    ].join(''),
    text: `${copy.body}\n\n${otp}`,
  };
}

const smtpTransports: Record<string, nodemailer.Transporter> = {};

type SmtpTarget = {
  host: string;
  port: number;
  connectionTimeout?: number;
  socketTimeout?: number;
};

// One transport per destination. Plain SMTP without TLS (the two NOSONAR lines, rule S5332) is limited to
// local mail catchers: in automated runs the target comes from automatedSmtpTarget(), which admits only
// loopback hosts; otherwise only from a developer's SMTP_HOST (docker-compose Mailpit; nothing else in the
// repository sets it). Production mail is designed to go through Resend over HTTPS (email-delivery-outcome.ts).
export function smtpTransport(options: SmtpTarget, signal?: AbortSignal) {
  const key = `${options.host}:${options.port}`;
  const defaults = { secure: false, ignoreTLS: true };
  if (signal) {
    const transportOptions: SMTPTransport.Options = {
      ...defaults,
      ...options,
      getSocket(_configuration, callback) {
        signal.throwIfAborted();
        const socket = createConnection({ host: options.host, port: options.port, signal });
        const failed = (error: Error) => callback(error);
        const timedOut = () => {
          socket.destroy(
            Object.assign(new Error('SMTP connection timed out'), { code: 'ETIMEDOUT' })
          );
        };
        socket.once('error', failed);
        socket.once('connect', () => {
          socket.off('error', failed);
          socket.off('timeout', timedOut);
          socket.setTimeout(0);
          callback(null, { connection: socket });
        });
        socket.setTimeout(options.connectionTimeout ?? 0, timedOut);
      },
    };
    return nodemailer.createTransport(transportOptions); // NOSONAR
  }
  smtpTransports[key] ??= nodemailer.createTransport({ ...defaults, ...options }); // NOSONAR
  return smtpTransports[key];
}

export function fallbackResend(provider: object, get: () => Resend | null) {
  return 'testOnly' in provider ? null : get();
}
