import { provesNotAccepted } from '@interdomestik/database/constants';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({
  sendMail: vi.fn(),
  resendSend: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: transport.sendMail }) }));
vi.mock('resend', () => ({
  Resend: function MockResend() {
    return { emails: { send: transport.resendSend } };
  },
}));

const PILOT = 'pilot-test+m0001@interdomestik.com';
const plain = { subject: 'fixture', html: '<p>fixture</p>', text: 'fixture' };
const limited = { ...plain, recipientLimit: 'pilot_test' } as const;
const outcomeOptions = { idempotencyKey: 'key', timeoutMs: 1000 };
const suppressed = { success: false, suppressed: true, error: 'email_suppressed' };

type Deployment = Record<string, string>;
const STAGING: Deployment = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  INTERDOMESTIK_DEPLOY_ENV: 'staging',
  // Wider than the pilot range on purpose: the limit must hold without the allow-list's help.
  EMAIL_RECIPIENT_ALLOWLIST: 'interdomestik.com,evil.test,office.example.test',
};
const PRODUCTION: Deployment = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  INTERDOMESTIK_DEPLOY_ENV: 'production',
};
const CLEARED = [
  'VERCEL',
  'VERCEL_URL',
  'VERCEL_ENV',
  'VERCEL_TARGET_ENV',
  'INTERDOMESTIK_DEPLOY_ENV',
  'CI',
  'EMAIL_RECIPIENT_ALLOWLIST',
  'SMTP_HOST',
  'E2E_SMTP_HOST',
];
const deploy = (env: Deployment) => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetModules();
  for (const key of CLEARED) vi.stubEnv(key, undefined);
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
  vi.stubEnv('PLAYWRIGHT', '0');
  vi.stubEnv('RESEND_API_KEY', 'fixture');
  vi.stubGlobal('fetch', transport.fetch);
  transport.sendMail.mockResolvedValue({ messageId: 'smtp-id', accepted: ['x'] });
  transport.resendSend.mockResolvedValue({ data: { id: 'sent-id' } });
  transport.fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'outcome-id' })));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const providerCalls = () =>
  transport.sendMail.mock.calls.length +
  transport.resendSend.mock.calls.length +
  transport.fetch.mock.calls.length;

const BYPASSES: [string, string][] = [
  ['another person', 'real.person@gmail.example'],
  ['the untagged mailbox', 'pilot-test@interdomestik.com'],
  ['another mailbox of the domain', 'info@interdomestik.com'],
  ['number below the range', 'pilot-test+m0000@interdomestik.com'],
  ['number above the range', 'pilot-test+m1401@interdomestik.com'],
  ['three digits', 'pilot-test+m001@interdomestik.com'],
  ['five digits', 'pilot-test+m00001@interdomestik.com'],
  ['another tag', 'pilot-test+x0001@interdomestik.com'],
  ['a second plus-tag', 'pilot-test+m0001+evil@interdomestik.com'],
  ['a plus-tag on another mailbox', 'info+m0001@interdomestik.com'],
  ['upper case', 'Pilot-Test+M0001@Interdomestik.com'],
  ['non-ASCII digit', 'pilot-test+m000\u0661@interdomestik.com'],
  ['non-ASCII letter that folds to ASCII', 'pilot-test+m0001@interdomesti\u212A.com'],
  ['subdomain', 'pilot-test+m0001@mail.interdomestik.com'],
  ['longer domain', `${PILOT}.evil.test`],
  ['trailing dot', `${PILOT}.`],
  ['second at sign', `${PILOT}@evil.test`],
  ['display name', `Pilot <${PILOT}>`],
  ['approved address as display name', `"${PILOT}" <victim@evil.test>`],
  ['approved address as comment', `victim@evil.test (${PILOT})`],
  ['comma list', `${PILOT}, victim@evil.test`],
  ['comma list of approved addresses', `${PILOT},pilot-test+m0002@interdomestik.com`],
  ['semicolon list', `victim@evil.test;${PILOT}`],
  ['group syntax', `team: ${PILOT}, victim@evil.test;`],
  ['bcc header injection', `${PILOT}\r\nBcc: victim@evil.test`],
  ['trailing line break', `${PILOT}\n`],
  ['surrounding space', ` ${PILOT}`],
  ['empty', ''],
];

describe('limited mail outside production', () => {
  it.each(BYPASSES)('refuses on every send path: %s', async (_kind, to) => {
    deploy(STAGING);
    const { sendEmail, sendEmailOutcome } = await import('./email');
    const { createEmailTelemetry, sendViaResend } = await import('./sign-in-otp-email');
    const code = 'email_suppressed';
    await expect(sendEmailOutcome('resend', to, limited, outcomeOptions)).resolves.toMatchObject({
      ok: false,
      retryable: false,
      code,
    });
    expect(provesNotAccepted(code)).toBe(true);
    await expect(sendEmail(to, limited)).resolves.toEqual(suppressed);
    const client = { emails: { send: transport.resendSend } } as unknown as Parameters<
      typeof sendViaResend
    >[0];
    await expect(
      sendViaResend(client, 'from@example.test', to, limited, {}, createEmailTelemetry())
    ).resolves.toEqual(suppressed);
    expect(providerCalls()).toBe(0);
    const refused = ['[EmailAllowList]', { outcome: 'refused', reason: 'not_pilot_test_address' }];
    expect(warn.mock.calls).toEqual([refused, refused, refused]);
  });

  it('refuses several recipients, also when each one is approved', async () => {
    deploy(STAGING);
    const { sendEmail } = await import('./email');
    for (const to of [[PILOT, 'victim@evil.test'], [PILOT, PILOT], [`${PILOT}, x@evil.test`]]) {
      await expect(sendEmail(to, limited)).resolves.toEqual(suppressed);
    }
    expect(providerCalls()).toBe(0);
  });

  it('never hands cc, bcc, a second to, or the limit itself to a provider', async () => {
    deploy(STAGING);
    const { sendEmail, sendEmailOutcome } = await import('./email');
    const smuggled = {
      ...limited,
      to: 'victim@evil.test',
      cc: 'victim@evil.test',
      bcc: ['victim@evil.test'],
      headers: { Bcc: 'victim@evil.test' },
    };
    await sendEmailOutcome('resend', PILOT, smuggled, outcomeOptions);
    await sendEmail(PILOT, smuggled);
    vi.stubEnv('SMTP_HOST', '127.0.0.1');
    await sendEmailOutcome('smtp', PILOT, smuggled, outcomeOptions);
    await sendEmail(PILOT, smuggled);
    const payloads = [
      JSON.parse(transport.fetch.mock.calls[0][1].body),
      transport.resendSend.mock.calls[0][0],
      ...transport.sendMail.mock.calls.map(([mail]) => mail),
    ];
    expect(payloads).toHaveLength(4);
    for (const payload of payloads) {
      expect([payload.to].flat()).toEqual([PILOT]);
      expect(JSON.stringify(payload)).not.toMatch(/victim|recipientLimit|"cc"|"bcc"/i);
    }
  });

  it.each(['0001', '0999', '1000', '1399', '1400'])('sends to approved number %s', async number => {
    deploy(STAGING);
    const to = `pilot-test+m${number}@interdomestik.com`;
    const { sendEmailOutcome } = await import('./email');
    await expect(sendEmailOutcome('resend', to, limited, outcomeOptions)).resolves.toEqual({
      ok: true,
      transport: 'resend',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('adds to the staging allow-list and never replaces it', async () => {
    deploy({ ...STAGING, EMAIL_RECIPIENT_ALLOWLIST: 'pilot-test+m0002@interdomestik.com' });
    const { sendEmail } = await import('./email');
    await expect(sendEmail(PILOT, limited)).resolves.toEqual(suppressed);
    expect(providerCalls()).toBe(0);
  });

  it.each<[string, Deployment, boolean]>([
    ['nothing set (local, CI)', {}, true],
    ['local', { INTERDOMESTIK_DEPLOY_ENV: 'local' }, true],
    ['development', { INTERDOMESTIK_DEPLOY_ENV: 'development' }, true],
    ['staging', STAGING, true],
    ['preview of the production project', { ...PRODUCTION, VERCEL_ENV: 'preview' }, true],
    ['custom Vercel target', { ...PRODUCTION, VERCEL_TARGET_ENV: 'qa' }, true],
    ['automated run', { ...PRODUCTION, INTERDOMESTIK_AUTOMATED: '1' }, true],
    ['automated run (CI=true)', { ...PRODUCTION, CI: 'true' }, true],
    ['automated run (NODE_ENV=test)', { ...PRODUCTION, NODE_ENV: 'test' }, true],
    ['CI spelled other than true', { ...PRODUCTION, CI: '1' }, false],
    ['production on Vercel', PRODUCTION, false],
    ['production image off Vercel', { INTERDOMESTIK_DEPLOY_ENV: 'production' }, false],
  ])('%s: limit applies = see table', async (_kind, env, applies) => {
    // The test runner is itself automation: each row starts as a real runtime and adds its signal.
    deploy({ NODE_ENV: 'production', ...env });
    vi.stubEnv('DATABASE_URL_RLS', 'postgresql://unused_rls@127.0.0.1:1/unused');
    const { sendEmail } = await import('./email');
    const result = await sendEmail('member@office.example.test', limited);
    expect(result.success).toBe(!applies);
    if (applies) expect(result).toEqual(suppressed);
  });
});

describe('mail without the limit', () => {
  it.each<[string, Deployment]>([
    ['local', {}],
    ['staging', STAGING],
    ['production', PRODUCTION],
  ])('keeps its behaviour: %s', async (_kind, env) => {
    deploy(env);
    const { sendEmail, sendEmailOutcome } = await import('./email');
    const to = 'member@office.example.test';
    await expect(sendEmail(to, plain)).resolves.toEqual({ success: true, id: 'sent-id' });
    await expect(sendEmailOutcome('resend', to, plain, outcomeOptions)).resolves.toEqual({
      ok: true,
      transport: 'resend',
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
