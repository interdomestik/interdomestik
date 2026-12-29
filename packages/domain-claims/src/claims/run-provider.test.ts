import { afterEach, expect, it, vi } from 'vitest';
import { provesNotAccepted } from '@interdomestik/domain-communications/types';
import { sendEmailOutcome } from '@interdomestik/domain-communications/email';
import { safeFailureCause } from '@interdomestik/domain-communications/notification-deliveries';
import { delivery, harness } from './run.test-support';

const mocks = vi.hoisted(() => ({
  withAuthority: vi.fn(),
  prepare: vi.fn(),
  sendMail: vi.fn(),
  resendFetch: vi.fn(),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withAuthority,
}));
vi.mock('./prepare-notification-delivery', () => ({ prepareNotificationDelivery: mocks.prepare }));
// domain-communications owns the nodemailer dependency and its email transport imports nodemailer's
// ESM entry; the mock targets that exact module. If an upgrade moves the entry, the mock no longer
// binds and the sendMail assertion below fails.
vi.mock('../../../domain-communications/node_modules/nodemailer/dist/esm/nodemailer.js', () => ({
  createTransport: () => ({ sendMail: mocks.sendMail }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('uses Resend once after an SMTP connection failure and holds its lost acknowledgement', async () => {
  vi.stubEnv('SMTP_HOST', 'localhost');
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
  vi.stubEnv('PLAYWRIGHT', '0');
  vi.stubGlobal('fetch', mocks.resendFetch);
  mocks.sendMail.mockRejectedValueOnce({ code: 'ECONNREFUSED', command: 'CONN' });
  mocks.resendFetch
    .mockRejectedValueOnce(
      new Error('Connection reset after the request was sent', { cause: { code: 'ECONNRESET' } })
    )
    .mockResolvedValueOnce(Response.json({ id: 'receipt' }));

  const row = delivery();
  const h = harness(mocks.withAuthority, mocks.prepare, [row]);
  mocks.prepare.mockResolvedValue({
    channel: 'email',
    locale: 'mk',
    to: 'member@example.test',
    rendered: { subject: 'Test', text: 'Test', html: '<p>Test</p>' },
  });
  h.sendEmail.mockImplementation(sendEmailOutcome);
  expect(await h.kick()).toMatchObject({ queued: 1, unconfirmed: 1 });
  expect(row).toMatchObject({
    state: 'failed',
    attempts: 2,
    transport: 'resend',
    lastErrorCode: 'acceptance_unknown',
  });

  h.setClock(Date.parse(row.nextAttemptAt) + 3_600_000);
  expect(await h.kick()).toMatchObject({ sent: 0 });
  expect(h.audit).toMatchObject([
    { action: 'notification.delivery_failed', metadata: { disposition: 'unconfirmed' } },
  ]);
  expect(mocks.sendMail).toHaveBeenCalledOnce();
  expect(mocks.resendFetch.mock.calls.map(([, init]) => init.headers['Idempotency-Key'])).toEqual([
    row.id,
  ]);
});

it.each([
  {
    failure: 'ENOTFOUND',
    respond: () => Promise.reject(new Error('DNS failure', { cause: { code: 'ENOTFOUND' } })),
    code: 'resend_pre_acceptance',
    cause: 'transport_unavailable',
  },
  {
    failure: 'HTTP 422',
    respond: () => Promise.resolve(new Response(null, { status: 422 })),
    code: 'resend_rejected',
    cause: 'provider_refused',
  },
] as const)('records $failure on the eighth Resend attempt', async ({ respond, code, cause }) => {
  vi.stubEnv('SMTP_HOST', '');
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
  vi.stubEnv('PLAYWRIGHT', '0');
  const fetch = vi.fn(respond);
  vi.stubGlobal('fetch', fetch);
  const row = delivery({ attempts: 7, lastErrorCode: 'lease_expired', transport: 'resend' });
  const h = harness(mocks.withAuthority, mocks.prepare, [row]);
  h.emailTransports.mockReturnValue(['resend']);
  mocks.prepare.mockResolvedValue({
    channel: 'email',
    locale: 'mk',
    to: 'member@example.test',
    rendered: { subject: 'Test', text: 'Test', html: '<p>Test</p>' },
  });
  h.sendEmail.mockImplementation(sendEmailOutcome);
  expect(await h.kick()).toMatchObject({
    queued: 0,
    unconfirmed: 0,
    failures: [{ id: row.id, code }],
  });
  expect(row).toMatchObject({ state: 'failed', attempts: 8, lastErrorCode: code });
  expect(fetch).toHaveBeenCalledOnce();
  if (!provesNotAccepted(row.lastErrorCode)) throw new Error('Expected proof of non-acceptance');
  expect(safeFailureCause(row.lastErrorCode)).toBe(cause);
});

it.each([1, 7])('audits an unconfirmed Resend HTTP 404 once at attempt %d', async attempts => {
  vi.stubEnv('SMTP_HOST', '');
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
  vi.stubEnv('PLAYWRIGHT', '0');
  const respond = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', respond);

  const row = delivery({
    attempts: attempts - 1,
    lastErrorCode: attempts > 1 ? 'lease_expired' : null,
    transport: 'resend',
  });
  const h = harness(mocks.withAuthority, mocks.prepare, [row]);
  h.emailTransports.mockReturnValue(['resend']);
  mocks.prepare.mockResolvedValue({
    channel: 'email',
    locale: 'mk',
    to: 'member@example.test',
    rendered: { subject: 'Test', text: 'Test', html: '<p>Test</p>' },
  });
  h.sendEmail.mockImplementation(sendEmailOutcome);
  expect(await h.kick()).toMatchObject({ unconfirmed: 1, queued: 0 });
  expect(row).toMatchObject({ state: 'failed', attempts, lastErrorCode: 'acceptance_unknown' });
  expect(await h.kick()).toMatchObject({ sent: 0, unconfirmed: 0 });
  expect(respond).toHaveBeenCalledOnce();
  expect(h.audit).toMatchObject([
    {
      action: 'notification.delivery_failed',
      metadata: { code: 'resend_ambiguous', disposition: 'unconfirmed' },
    },
  ]);
});
