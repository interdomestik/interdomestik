import { fixtureSessionAuthority, refuseAcceptance } from '@/test/member-acceptance.test-support';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  // prettier-ignore
  intake: vi.fn((props: Record<string, unknown>) => <div data-testid="claim-draft-intake-props">{JSON.stringify(props)}<button data-testid="claim-draft-submit-disabled" type="button" disabled>Dormant submit</button></div>),
  session: vi.fn(),
  authority: vi.fn(),
  member: vi.fn(),
  tenant: vi.fn(() => 'tenant_ks'),
  msg: vi.fn(async () => ({ freeStart: { marker: 'page-scoped' } })),
  t: vi.fn(async () => (key: string) => key),
  head: vi.fn(() => Promise.resolve(new Headers({ host: 'interdomestik.localhost' }))),
  go: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));

vi.mock('next-intl/server', () => ({
  getTranslations: h.t,
}));
vi.mock('next/navigation', () => ({ redirect: h.go }));
vi.mock('next/headers', () => ({ headers: h.head }));
vi.mock('@/components/claims/claim-draft-intake', () => ({
  ClaimDraftIntake: (props: Record<string, unknown>) => h.intake(props),
}));
vi.mock('@/components/shell/session', () => ({ getSessionSafe: h.session }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: h.authority }));
vi.mock('@/i18n/messages', () => ({ loadMessagesForNamespaces: h.msg }));
vi.mock('@interdomestik/domain-membership-billing/subscription', () => ({
  hasActiveMembership: h.member,
}));
vi.mock('@interdomestik/shared-auth', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/shared-auth')>()),
  ensureTenantId: h.tenant,
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href = '#', ...props }: React.ComponentProps<'a'>) => (
    <a {...props} href={href.startsWith('/') ? `/en${href}` : href}>
      {children}
    </a>
  ),
}));

import NewClaimPage from './page';
import { resolveConfiguredNeutralOtpHost } from '@/app/api/auth/[...all]/neutral-otp-boundary';
import { resolveClaimStartHandoff } from './_core.entry';

type Query = Record<string, string | string[] | undefined>;
// prettier-ignore
const loadPage = (query: Query = {}) => NewClaimPage({ params: Promise.resolve({ locale: 'en' }), searchParams: Promise.resolve(query) }), poisonedQuery = Object.setPrototypeOf({ mode: 'drafts' }, ['__proto__', 'x']), ok = ['member', 'tenant_ks', new Headers({ host: 'interdomestik.localhost' })] as const;

describe('NewClaimPage dormant draft intake', () => {
  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    vi.clearAllMocks();
    h.head.mockReset();
    h.head.mockResolvedValue(new Headers({ host: 'interdomestik.localhost' }));
    // prettier-ignore
    h.session.mockResolvedValue({ user: { id: 'member-1', role: 'member', tenantId: 'tenant_ks' } });
    h.member.mockResolvedValue(true);
    h.authority.mockImplementation(async () => {
      const session = await h.session();
      if (!session) return null;
      return { session, authority: fixtureSessionAuthority(session.user.tenantId, session.user) };
    });
  });

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    const tree = await loadPage();
    expect(tree.props).toMatchObject({
      refusal: { ok: false, failure: { code: 'acceptance_required' } },
    });
    expect(h.member).not.toHaveBeenCalled();
    expect(h.intake).not.toHaveBeenCalled();
  });

  it('normalizes the accepted diaspora handoff only', () => {
    // prettier-ignore
    expect(resolveClaimStartHandoff({ source: 'diaspora-green-card', country: 'IT', incidentLocation: 'abroad' }))
      .toEqual({ source: 'diaspora-green-card', country: 'IT', incidentLocation: 'abroad' });
    // prettier-ignore
    expect(resolveClaimStartHandoff({ source: 'diaspora-green-card', country: 'FR', incidentLocation: 'abroad' })).toBeNull();
  });

  it.each([
    ['interdomestik.localhost:3000', 'interdomestik.localhost:3000'],
    ['INTERDOMESTIK.127.0.0.1.nip.io:3000', 'interdomestik.127.0.0.1.nip.io:3000'],
    ['https://interdomestik.localhost:3000', null],
    ['interdomestik.localhost:3000/path', null],
    ['ida.localhost:3000', null],
    ['front-door.localhost:3000', null],
  ])('accepts only an exact configured door host: %s', (configured, expected) => {
    vi.stubEnv('NEUTRAL_DOOR_HOST', configured);
    expect(resolveConfiguredNeutralOtpHost()).toBe(expected);
  });

  it('accepts no OTP host while only the retired IDA_HOST is set', () => {
    vi.stubEnv('IDA_HOST', 'interdomestik.localhost:3000');
    expect(resolveConfiguredNeutralOtpHost()).toBeNull();
  });

  it('preserves route context and renders the dormant intake for an active member', async () => {
    vi.stubEnv('NEUTRAL_DOOR_HOST', 'interdomestik.localhost:3000');
    const handoffContext = {
      source: 'diaspora-green-card',
      country: 'IT',
      incidentLocation: 'abroad',
    } as const;
    const tree = await loadPage({ category: 'travel', ...handoffContext });
    render(tree);
    expect(h.session).toHaveBeenCalledOnce();
    expect(h.t).toHaveBeenCalledWith({ locale: 'en', namespace: 'claims' });
    expect(h.authority).toHaveBeenCalledOnce();
    expect(h.member).toHaveBeenCalledWith('member-1', expect.anything());
    expect(readTenantAuthority(h.member.mock.calls[0]?.[1]).tenantId).toBe('tenant_ks');
    // prettier-ignore
    expect(h.intake).toHaveBeenCalledWith({ draftAccount: { emailVerified: false, expectedContext: { ownerUserId: 'member-1', tenantId: 'tenant_ks' } }, freeStartMessages: { freeStart: { marker: 'page-scoped' } }, handoffContext, initialCategory: 'travel', locale: 'en', managerOnly: false, neutralOtpHost: 'interdomestik.localhost:3000', tenantId: 'tenant_ks' });
    expect(screen.getByTestId('new-claim-page-ready')).toBeInTheDocument();
    expect(screen.getByTestId('claim-draft-intake-props')).toBeInTheDocument();
    expect(screen.getByTestId('claim-draft-submit-disabled')).toBeDisabled();
  });

  it('refuses an unauthenticated request before reading membership', async () => {
    h.session.mockResolvedValueOnce(null);
    const tree = await loadPage();
    expect(tree.props).toMatchObject({ refusal: { ok: false, failure: { code: 'UNAUTHORIZED' } } });
    expect(h.head).not.toHaveBeenCalled();
    expect(h.member).not.toHaveBeenCalled();
  });

  it('preserves the active-member gate and localized pricing link', async () => {
    h.member.mockResolvedValueOnce(false);
    const tree = await loadPage();
    render(tree);
    expect(screen.getByTestId('new-claim-page-ready')).toBeInTheDocument();
    const plans = screen.getByRole('link', { name: 'gate.view_plans' });
    expect(plans).toHaveAttribute('href', '/en/pricing');
    expect(plans).toHaveClass('min-h-14', '[@media(any-pointer:coarse)]:min-h-14', 'w-full');
    expect(plans).not.toHaveClass('[@media(any-pointer:coarse)]:min-h-11');
    expect(h.intake).not.toHaveBeenCalled();
    expect(h.msg).not.toHaveBeenCalled();
  });

  // prettier-ignore
  it.each([
    ['array mode', { mode: ['drafts'] }, ...ok],
    ['hidden key', poisonedQuery, ...ok],
    ['extra key', { mode: 'drafts', source: 'x' }, ...ok],
    ['case drift', { mode: 'Drafts' }, ...ok],
    ['whitespace', { mode: ' drafts' }, ...ok],
    ['other role', { mode: 'drafts' }, 'agent', 'tenant_ks', new Headers({ host: 'interdomestik.localhost' })],
    ['tenant mismatch', { mode: 'drafts' }, 'member', 'tenant_mk', new Headers({ host: 'interdomestik.localhost' })],
    ['spoofed host', { mode: 'drafts' }, 'member', 'tenant_ks', new Headers({ host: 'ida.attacker.example' })],
    ['forwarded mismatch', { mode: 'drafts' }, 'member', 'tenant_ks', new Headers({ host: 'interdomestik.localhost', 'x-forwarded-host': 'attacker.example' })],
  ])('fails closed for %s', async (_case, query, role, tenantId, requestHeaders) => {
    h.member.mockResolvedValueOnce(false);
    h.session.mockResolvedValueOnce({ user: { id: 'member-1', role, tenantId } });
    h.tenant.mockReturnValueOnce(tenantId);
    h.head.mockResolvedValueOnce(requestHeaders);
    render(await loadPage(query));
    expect(h.intake).not.toHaveBeenCalled();
  });

  it.each(['member', 'user'])('admits fulfilled inactive %s to exact manager mode', async role => {
    h.session.mockResolvedValueOnce({
      user: { id: 'member-1', role, tenantId: 'tenant_ks' },
    });
    h.member.mockResolvedValueOnce(false);
    const tree = await loadPage({ mode: 'drafts' });
    render(tree);
    expect(h.intake).toHaveBeenCalledWith(expect.objectContaining({ managerOnly: true }));

    h.member.mockRejectedValueOnce(new Error('member unavailable'));
    await expect(loadPage({ mode: 'drafts' })).rejects.toThrow('member unavailable');
  });

  it('reads no membership and grants no access without a session authority', async () => {
    h.authority.mockResolvedValueOnce(null);
    render(await loadPage({}));
    expect(h.member).not.toHaveBeenCalled();
    expect(h.intake).not.toHaveBeenCalled();
  });
});
