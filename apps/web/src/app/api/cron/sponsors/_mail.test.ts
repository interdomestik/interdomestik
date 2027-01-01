import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { renderSponsorMail } from '@interdomestik/domain-communications/sponsor-mail';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ send: vi.fn(), activate: vi.fn(), suppress: vi.fn() }));
vi.mock('@interdomestik/domain-communications/email', async original => ({
  ...(await original<typeof import('@interdomestik/domain-communications/email')>()),
  configuredEmailTransports: () => ['smtp', 'resend'],
  sendEmailOutcome: h.send,
  isEmailSuppressed: h.suppress,
}));
vi.mock('@/lib/member-activation-invite', () => ({ sendSponsorActivationInvite: h.activate }));
vi.mock('@/lib/tenant/tenant-hosts', () => ({
  coerceTenantId: (id: string) => (id === 'tenant_ks' ? id : null),
  preferredLocaleForTenant: () => 'en',
  resolveTenantAppOrigin: () => 'https://tenant.example',
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'x'.repeat(32),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));
import { sponsorMailDeps } from './_mail';

const tenant = 'tenant_ks';
const authority = mintTestTenantAuthority(tenant);
const accepted = { ok: true, transport: 'smtp' };
const template = renderSponsorMail({
  locale: 'en',
  firstName: 'Ana',
  supportEmail: 'help@example.test',
  companyName: 'Company',
  kind: 'sponsor_notice',
  entityName: 'Controller',
  startDate: '1 January 2027',
  termEnd: '1 January 2028',
  optOutUrl: 'https://tenant.example/en/sponsor/opt-out/token',
  loginUrl: 'https://tenant.example/en/login',
});
const handoff = { id: 'opaque-outbox-id', sendBy: 100, canSend: () => true };
const activation = (email: string) => ({
  account: { tenantId: tenant, subject: 'member-id', email },
  locale: 'en' as const,
  sendBy: 100,
  deliver: vi.fn(),
});

describe('sponsor mail adapter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    h.send.mockResolvedValue(accepted);
    h.activate.mockResolvedValue(accepted);
  });

  it.each(['alex@', '@example.test', 'alex@.'])(
    'refuses incomplete recipient %s before either send path',
    async email => {
      const deps = sponsorMailDeps(tenant, authority);
      const missing = { ok: false, code: 'recipient_missing', retryable: false };
      await expect(deps?.sendMail(email, template, handoff)).resolves.toMatchObject(missing);
      await expect(deps?.sendActivation(activation(email))).resolves.toMatchObject(missing);
      expect(h.send).not.toHaveBeenCalled();
      expect(h.activate).not.toHaveBeenCalled();
    }
  );

  it('refuses an unsupported tenant without sending', () => {
    expect(sponsorMailDeps('unknown', authority)).toBeNull();
    expect(h.send).not.toHaveBeenCalled();
    expect(h.activate).not.toHaveBeenCalled();
  });

  it('hands the rendered input to exactly one provider with the committed deadline and opaque ID', async () => {
    const deps = sponsorMailDeps(tenant, authority);
    expect(await deps?.sendMail('current@example.test', template, handoff)).toEqual(accepted);
    expect(h.send).toHaveBeenCalledExactlyOnceWith(
      'smtp',
      'current@example.test',
      expect.objectContaining({
        subject: expect.any(String),
        html: expect.stringContaining('Controller'),
        text: expect.stringContaining('Company'),
      }),
      {
        idempotencyKey: handoff.id,
        timeoutMs: 20_000,
        automatedCatcher: false,
        deadlineMs: handoff.sendBy,
        canDispatch: handoff.canSend,
        deadlineNow: expect.any(Function),
      }
    );
    expect(h.activate).not.toHaveBeenCalled();
  });

  it("writes dates in the recipient's language and falls back to the tenant's", () => {
    const deps = sponsorMailDeps(tenant, authority);
    const date = new Date('2027-01-01T12:00:00.000Z');
    expect(deps?.formatDate(date)).toContain('January');
    expect(deps?.formatDate(date, 'mk')).toContain('јануари');
  });

  it.each(['smtp_pre_acceptance', 'smtp_ambiguous'])(
    'returns typed %s without fallback',
    async code => {
      const result = { ok: false, retryable: true, code, detail: 'private provider response' };
      h.send.mockResolvedValue(result);
      expect(
        await sponsorMailDeps(tenant, authority)?.sendMail(
          'current@example.test',
          template,
          handoff
        )
      ).toEqual(result);
      expect(h.send).toHaveBeenCalledOnce();
    }
  );

  it.each(['aged_mail', 'lease_lost'])('forwards a closed sponsorship handoff at %s', async () => {
    h.send.mockImplementation((_transport, _to, _template, options) => {
      expect(options.canDispatch()).toBe(false);
      return { ok: false, code: 'transport_deadline_elapsed' };
    });
    expect(
      await sponsorMailDeps(tenant, authority)?.sendMail('current@example.test', template, {
        ...handoff,
        canSend: () => false,
      })
    ).toMatchObject({ ok: false, code: 'transport_deadline_elapsed' });
  });

  it('keeps activation on the tenant-bound auth helper and rejects mismatched input', async () => {
    const deps = sponsorMailDeps(tenant, authority);
    const input = activation('current@example.test');
    expect(await deps?.sendActivation(input)).toEqual(accepted);
    expect(
      await deps?.sendActivation({ ...input, account: { ...input.account, tenantId: 'tenant_mk' } })
    ).toBe('unsent');
    expect(h.activate).toHaveBeenCalledExactlyOnceWith(input);
    expect(h.send).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'preserves suppression without a receipt (activation=%s)',
    async invite => {
      h.suppress.mockReturnValue(true);
      const deps = sponsorMailDeps(tenant, authority);
      const email = 'member@other.invalid';
      const result = invite
        ? await deps?.sendActivation(activation(email))
        : await deps?.sendMail(email, template, handoff);
      expect(result).toMatchObject({ ok: false, code: 'email_suppressed' });
      expect(h.send).not.toHaveBeenCalled();
      expect(h.activate).not.toHaveBeenCalled();
    }
  );
});
