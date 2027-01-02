import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import * as email from '@interdomestik/domain-communications/email';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sponsorMailDeps } from './_mail';

const edge = vi.hoisted(() => ({ smtpSetup: vi.fn(), smtp: vi.fn(), resend: vi.fn() }));
vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'synthetic-fixture-secret',
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));
vi.mock('@/lib/member-activation-invite', () => ({ sendSponsorActivationInvite: vi.fn() }));
vi.mock(
  '../../../../../../../packages/domain-communications/src/sign-in-otp-email',
  async original => ({
    ...(await original<
      typeof import('../../../../../../../packages/domain-communications/src/sign-in-otp-email')
    >()),
    smtpTransport: (target: unknown) => {
      edge.smtpSetup(target);
      return { sendMail: edge.smtp };
    },
  })
);

const tenant = 'tenant_ks';
const recipient = 'work@example.test';
const template = { subject: 'Company notice', text: 'fixture', html: '<p>fixture</p>' };
const dbEpoch = Date.parse('2027-01-01T00:00:00Z');

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('BETTER_AUTH_URL', 'http://ida.localhost:3000');
  vi.stubEnv('INTERDOMESTIK_DEPLOY_ENV', '');
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '');
  vi.stubEnv('PLAYWRIGHT', '');
  vi.stubEnv('RESEND_API_KEY', 'synthetic-fixture-key');
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  vi.setSystemTime(dbEpoch - 6000);
  edge.smtp.mockResolvedValue({ accepted: [recipient], rejected: [] });
  edge.resend.mockResolvedValue({ ok: true, json: () => Promise.resolve({ id: 'receipt' }) });
  vi.stubGlobal('fetch', edge.resend);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(['smtp', 'resend'] as const)(
  'distinguishes a stored group address from a suppressed mailbox before entering %s',
  async transport => {
    vi.stubEnv('SMTP_HOST', transport === 'smtp' ? '127.0.0.1' : '');
    const deps = sponsorMailDeps(tenant, mintTestTenantAuthority(tenant));
    if (!deps) throw new Error('Missing sponsor mail adapter');
    for (const [to, code] of [
      ['staff:' + recipient, 'recipient_missing'],
      ['work@example.invalid', 'email_suppressed'],
    ]) {
      await expect(
        deps.sendMail(to, template, {
          id: 'opaque-row',
          sendBy: performance.now() + 100,
          canSend: () => true,
        })
      ).resolves.toMatchObject({ ok: false, retryable: false, code });
      expect(edge.smtp).not.toHaveBeenCalled();
      expect(edge.resend).not.toHaveBeenCalled();
    }
  }
);

it.each(['smtp', 'resend'] as const)(
  'uses one %s deadline at provider entry after setup or request construction',
  async transport => {
    vi.stubEnv('SMTP_HOST', transport === 'smtp' ? '127.0.0.1' : '');
    const deps = sponsorMailDeps(tenant, mintTestTenantAuthority(tenant));
    if (!deps) throw new Error('Missing sponsor mail adapter');
    const call = transport === 'smtp' ? edge.smtp : edge.resend;
    for (const [limit, delay] of [
      [12, 11],
      [12, 12],
      [18, 17],
      [18, 18],
      [25, 24],
      [25, 25],
    ]) {
      call.mockClear();
      const sendBy = performance.now() + limit;
      const advance = () => vi.advanceTimersByTime(delay);
      edge.smtpSetup.mockImplementation(advance);
      const json = JSON.stringify;
      const serialization = vi.spyOn(JSON, 'stringify').mockImplementation((value: unknown) => {
        if (
          transport === 'resend' &&
          typeof value === 'object' &&
          value &&
          'html' in value &&
          'to' in value
        )
          advance();
        return json(value);
      });
      try {
        const result = await deps.sendMail(recipient, template, {
          id: 'opaque-row',
          sendBy,
          canSend: () => true,
        });
        if (delay < limit) {
          expect(result).toEqual({ ok: true, transport });
          expect(call).toHaveBeenCalledOnce();
        } else {
          expect(result).toMatchObject({ ok: false, code: 'transport_deadline_elapsed' });
          expect(call).not.toHaveBeenCalled();
        }
      } finally {
        serialization.mockRestore();
      }
    }
    expect(transport === 'smtp' ? edge.resend : edge.smtp).not.toHaveBeenCalled();
  }
);

it('checks the shorter callback credential after SMTP setup independently of the DB deadline', async () => {
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  const deps = sponsorMailDeps(tenant, mintTestTenantAuthority(tenant));
  const credential = performance.now() + 1;
  edge.smtpSetup.mockImplementation(() => vi.advanceTimersByTime(1));
  await expect(
    deps?.sendMail(
      recipient,
      template,
      {
        id: 'opaque-row',
        sendBy: credential + 100,
        canSend: () => performance.now() < credential,
      },
      true
    )
  ).resolves.toMatchObject({ ok: false, code: 'transport_deadline_elapsed' });
  expect(edge.smtp).not.toHaveBeenCalled();
  expect(edge.resend).not.toHaveBeenCalled();
});

it('keeps the automated catcher limited to scoped activation', async () => {
  vi.stubEnv('INTERDOMESTIK_AUTOMATED', '1');
  vi.stubEnv('E2E_SMTP_HOST', '127.0.0.1');
  vi.stubEnv('E2E_SMTP_PORT', '1025');
  const deps = sponsorMailDeps(tenant, mintTestTenantAuthority(tenant));
  const handoff = { id: 'opaque-row', sendBy: performance.now() + 100, canSend: () => true };
  await expect(deps?.sendMail(recipient, template, handoff)).resolves.toMatchObject({
    ok: false,
    code: 'email_unconfigured',
  });
  expect(edge.smtpSetup).not.toHaveBeenCalled();
  expect(edge.smtp).not.toHaveBeenCalled();
  await expect(deps?.sendMail(recipient, template, handoff, true)).resolves.toEqual({
    ok: true,
    transport: 'smtp',
  });
  expect(edge.smtp).toHaveBeenCalledOnce();
  expect(edge.resend).not.toHaveBeenCalled();
});

it.each([
  ['automated with catcher', '1', '127.0.0.1', ['smtp']],
  ['automated without catcher', '1', '', []],
  ['non-automated with catcher', '0', '127.0.0.1', ['smtp', 'resend']],
  ['non-automated without catcher', '0', '', ['smtp', 'resend']],
] as const)(
  'routes non-activation company mail when %s',
  async (_mode, automated, catcher, configured) => {
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', automated);
    vi.stubEnv('E2E_SMTP_HOST', catcher);
    vi.stubEnv('E2E_SMTP_PORT', '2525');
    vi.stubEnv('SMTP_HOST', 'smtp.example.test');
    vi.stubEnv('SMTP_PORT', '2526');
    expect(email.configuredEmailTransports()).toEqual(configured);
    const deps = sponsorMailDeps(tenant, mintTestTenantAuthority(tenant));
    if (!deps) throw new Error('Missing sponsor mail adapter');
    const handoff = { id: 'opaque-row', sendBy: performance.now() + 100, canSend: () => true };
    const send = vi.spyOn(email, 'sendEmailOutcome');
    const unavailable = {
      ok: false,
      retryable: true,
      code: 'email_unconfigured',
      detail: 'email_unconfigured',
    };
    const smtpHost = automated === '0' ? 'smtp.example.test' : null;
    const outcome = smtpHost ? { ok: true, transport: 'smtp' } : unavailable;

    await expect(deps.sendMail(recipient, template, handoff)).resolves.toEqual(outcome);
    expect(send).toHaveBeenCalledTimes(smtpHost ? 1 : 0);
    await expect(
      email.sendEmailOutcome('smtp', recipient, template, {
        idempotencyKey: handoff.id,
        timeoutMs: 100,
        automatedCatcher: false,
      })
    ).resolves.toEqual(outcome);

    const target = expect.objectContaining({ host: smtpHost, port: 2526 });
    expect(edge.smtpSetup.mock.calls).toEqual(smtpHost ? [[target], [target]] : []);
    expect(edge.smtp).toHaveBeenCalledTimes(smtpHost ? 2 : 0);
    expect(edge.resend).not.toHaveBeenCalled();
  }
);
