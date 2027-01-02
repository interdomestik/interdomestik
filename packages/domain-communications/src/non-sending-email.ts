import addressparser from 'nodemailer/lib/addressparser';
import MimeNode from 'nodemailer/lib/mime-node';
import { allowListRefusal, recipientPolicy, recordAllowListRefusal } from './recipient-allow-list';

export type EmailRecipients = string | readonly string[];
export const suppressedEmailResult = {
  success: false,
  suppressed: true,
  error: 'email_suppressed',
} as const;

export const isAutomatedEmail = (): boolean =>
  ['INTERDOMESTIK_AUTOMATED', 'PLAYWRIGHT'].some(key => process.env[key] === '1');

// The existing credential-mail opt-in: automation plus a validated E2E loopback catcher.
export function automatedSmtpTarget() {
  const host = process.env.E2E_SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.E2E_SMTP_PORT?.trim() || '1025');
  const valid =
    ['127.0.0.1', 'localhost', '::1'].includes(host) &&
    Number.isInteger(port) &&
    port > 0 &&
    port < 65536;
  if (!valid) return 'rejected' as const;
  return { host, port, connectionTimeout: 5000, socketTimeout: 10000 };
}

/** Parse mailbox syntax, never display-name text, before applying RFC 2606/6761. */
export function isNonSendingEmail(mailbox: string): boolean {
  if (!mailbox.includes('@')) return false;
  const domain = mailbox
    .slice(mailbox.lastIndexOf('@') + 1)
    .toLowerCase()
    .replace(/\.$/, '');
  return domain === 'invalid' || domain.endsWith('.invalid');
}

const parseMailboxes = (value: string) => addressparser(value, { flatten: true });

/** Exact sponsor recipients must also survive SMTP's envelope normalization. */
export function isExactEmailRecipient(value: string): boolean {
  const separator = value.lastIndexOf('@');
  if (value.length > 254 || separator < 1 || !/[^.]/u.test(value.slice(separator + 1)))
    return false;
  const parsed = parseMailboxes(value);
  if (parsed.length !== 1 || parsed[0]?.address !== value) return false;
  const envelope = new MimeNode().setHeader('to', value).getEnvelope().to;
  return envelope.length === 1 && envelope[0] === value;
}

export function selectEmailRecipients(
  to: EmailRecipients,
  automatedCatcher = false
): string | string[] {
  const policy = recipientPolicy();
  if (policy === 'refuse_all') {
    // A hosted runtime without a known deployment environment mails nobody; recorded once.
    recordAllowListRefusal('deploy_env_unknown');
    return '';
  }
  const target = automatedCatcher && isAutomatedEmail() ? automatedSmtpTarget() : null;
  const catcherAllowed = !!target && target !== 'rejected';
  const values = typeof to === 'string' ? [to] : to;
  const recipients = values
    .flatMap(parseMailboxes)
    .map(mailbox => mailbox.address)
    .filter(mailbox => {
      if (!mailbox) return false;
      // The staging allow-list applies on top of the reserved-domain rule, which the automated
      // catcher never lifts where the allow-list is active.
      const allowList = policy === 'allowlist';
      if ((allowList || !catcherAllowed) && isNonSendingEmail(mailbox)) return false;
      const refusal = allowList ? allowListRefusal(mailbox) : null;
      if (refusal) recordAllowListRefusal(refusal);
      return !refusal;
    });
  return recipients.length > 1 ? recipients : (recipients[0] ?? '');
}

export function isEmailSuppressed(to: EmailRecipients, automatedCatcher = false): boolean {
  return !selectEmailRecipients(to, automatedCatcher);
}
