import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';
import { sendResendOutcome, smtpDeliveryFailure } from './email-delivery-outcome';

// WP-11: "an e-mail to a member whose locale is mk is in Macedonian, by a test per template".
// The templates are found by the send path: every file that hands a message to the mail
// transport is listed here with the test that renders its Macedonian text.
const root = fileURLToPath(new URL('../../../', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(`${root}${dir}`, { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory())
      return /^(node_modules|__tests__)$/.test(entry.name) ? [] : sources(path);
    return /\.tsx?$/.test(path) && !/\.(test|spec|fixture|proof)\b|test-support/.test(path)
      ? [path]
      : [];
  });
}

const files = new Map(
  [
    'apps/web/src',
    ...readdirSync(`${root}packages`)
      .filter(name => name !== 'database')
      .map(name => `packages/${name}/src`),
  ]
    .filter(dir => readdirSync(`${root}${dir.slice(0, -4)}`).includes('src'))
    .flatMap(sources)
    .map(path => [path, readFileSync(`${root}${path}`, 'utf8')] as const)
);

function filesMatching(pattern: RegExp) {
  return [...files]
    .filter(([, text]) => pattern.test(text))
    .map(([path]) => path)
    .sort((a, b) => a.localeCompare(b));
}

const comms = 'packages/domain-communications/src';
const billing = 'packages/domain-membership-billing/src';

// File that calls the transport -> the Macedonian proof of what it sends.
const SEND_PATHS: Record<string, string> = {
  // Named senders; each is classified below.
  [`${comms}/email.ts`]: `${comms}/mail-send-paths.test.ts`,
  [`${comms}/dunning-email.ts`]: `${comms}/email/templates/dunning.test.ts`,
  [`${comms}/email-transport.ts`]: `${comms}/mail-send-paths.test.ts`,
  // Sign-in codes, password resets and activation mails, in the saved language of the person.
  [`${comms}/auth-delivery.ts`]: `${comms}/auth-delivery.test.ts`,
  [`${comms}/sign-in-otp-email.ts`]: `${comms}/email.test.ts`,
  [`${comms}/engagement-email.ts`]: `${comms}/mail-send-paths.test.ts`,
  [`${comms}/notifications/notify-helpers.ts`]: `${comms}/mail-send-paths.test.ts`,
  'apps/web/src/actions/thank-you-letter/send.core.ts': `${comms}/email/thank-you-letter.test.ts`,
  'apps/web/src/app/api/cron/sponsors/_mail.ts': `${comms}/sponsor-mail/sponsor-mail.test.ts`,
  'apps/web/src/features/admin/verification/server/mutations/cash-mail.ts':
    'apps/web/src/features/admin/verification/server/mutations/verify-attempt.cash-mail.test.ts',
  'apps/web/src/lib/auth/different-email-recovery-email.ts':
    'apps/web/src/lib/auth/different-email-recovery-email.test.ts',
  'apps/web/src/lib/notifications/content-notifications.ts': `${comms}/mail-send-paths.test.ts`,
  'packages/domain-claims/src/claims/notification-delivery-runner.ts': `${comms}/claim-mail/claim-mail.test.ts`,
  [`${billing}/expiry-deliveries/index.ts`]: `${comms}/membership-renewal-mail/membership-renewal-mail.test.ts`,
  [`${billing}/sponsors/mail-sender.ts`]: `${comms}/sponsor-mail/sponsor-mail.test.ts`,
};

// Senders that production code never calls. Calling one needs its localized text first.
const UNSENT = [
  'sendClaimSubmittedEmail',
  'sendStatusChangedEmail',
  'sendMemberWelcomeEmail',
  'notifyNewMessage',
  'notifyDocumentRequested',
  'notifyTriageComplete',
  'notifyMembershipRenewal',
  'notifyClaimAssigned',
];

// English campaign mail, reached only from the cores behind the closed (410) cron routes.
const DORMANT_CAMPAIGNS: Record<string, string[]> = {
  sendOnboardingEmail: ['apps/web/src/app/api/cron/engagement/_core.ts'],
  sendCheckinEmail: ['apps/web/src/app/api/cron/engagement/_core.ts'],
  sendEngagementDay30Email: ['apps/web/src/app/api/cron/engagement/_core.ts'],
  sendEngagementDay60Email: ['apps/web/src/app/api/cron/engagement/_core.ts'],
  sendEngagementDay90Email: ['apps/web/src/app/api/cron/engagement/_core.ts'],
  sendSeasonalEmail: ['apps/web/src/app/api/cron/engagement/_seasonal.ts'],
  sendNpsSurveyEmail: ['apps/web/src/app/api/cron/nps/_core.ts'],
};

function callers(name: string) {
  const call = new RegExp(`(?<!function |async )\\b${name}\\(`);
  const definitions = [`${comms}/email.ts`, `${comms}/engagement-email.ts`];
  return filesMatching(call).filter(path => !definitions.includes(path));
}

describe('mail send paths', () => {
  it('lists every file that hands a message to the mail transport', () => {
    const transport =
      /\b(sendEmail|sendEmailOutcome|sendMail|sendViaResend)\(|emails\.send\(|deps\.sendEmail \?\?|= sendEmail\b/;
    expect(filesMatching(transport)).toEqual(
      Object.keys(SEND_PATHS).sort((a, b) => a.localeCompare(b))
    );
    for (const proof of Object.values(SEND_PATHS)) {
      expect(() => readFileSync(`${root}${proof}`, 'utf8'), proof).not.toThrow();
    }
  });

  it.each(UNSENT)('%s has no production caller', name => {
    const wrappers = [
      `${comms}/notifications/notify.ts`,
      'apps/web/src/lib/notifications/content-notifications.ts',
      'apps/web/src/lib/notifications.core.ts',
    ];
    const outside = callers(name).filter(path => !wrappers.includes(path));
    // The one staff helper that mails an assignment is reached only through notifyClaimAssigned.
    expect(outside).toEqual([]);
  });

  it.each(Object.entries(DORMANT_CAMPAIGNS))(
    '%s is reached only behind a closed route',
    (name, by) => {
      expect(callers(name)).toEqual([...by].sort((a, b) => a.localeCompare(b)));
    }
  );

  it('promises no round-the-clock help and prints no telephone number in campaign mail', () => {
    const text = files.get(`${comms}/email/templates/engagement.ts`);
    expect(text).toBeDefined();
    expect(text).not.toMatch(/24\s*\/\s*7|\b24\s?h|hotline|\+?\d{3}[\s-]?\d{2}[\s-]?\d{3}/i);
  });

  it('declares no platform schedule for the campaign routes', () => {
    const vercel = JSON.parse(readFileSync(`${root}apps/web/vercel.json`, 'utf8'));
    expect(vercel.crons).toEqual([]);
  });
});

describe('provider admission evidence used by the sponsor sender', () => {
  it('recognizes bounded SMTP refusal and holds uncertain DATA', () => {
    expect(
      smtpDeliveryFailure({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 })
    ).toMatchObject({ code: 'smtp_pre_acceptance', retryable: false });
    expect(
      smtpDeliveryFailure({ code: 'ECONNRESET', command: 'DATA', responseCode: 451 })
    ).toMatchObject({ code: 'smtp_ambiguous' });
  });

  it.each([
    [400, 'resend_rejected', false],
    [429, 'resend_rejected', true],
    [408, 'resend_ambiguous', true],
    [409, 'resend_ambiguous', true],
    [500, 'resend_ambiguous', true],
    [200, 'resend_unknown', true],
  ])('classifies Resend %s with one provider call', async (status, code, retryable) => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: status === 200, status, json: () => Promise.resolve({}) });
    vi.stubGlobal('fetch', fetch);
    try {
      const mail = {
        from: 'sender@example.test',
        to: 'member@example.test',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test',
      };
      const result = await sendResendOutcome(
        'synthetic-key',
        mail,
        'outbox-id',
        new AbortController().signal,
        () => undefined
      );
      expect(result).toMatchObject({ ok: false, code, retryable });
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
