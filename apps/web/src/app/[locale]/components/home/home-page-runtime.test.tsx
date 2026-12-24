import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  account: vi.fn(),
  contacts: vi.fn(),
  funnel: vi.fn((_: unknown) => null),
  hero: vi.fn((_: unknown) => null),
  host: vi.fn((): string | null => 'tenant_al'),
  intake: vi.fn((_: unknown): ReactNode => null),
  replace: vi.fn(),
  session: vi.fn(),
}));
// The real contacts, watched: the country they are asked for is the contact authority.
vi.mock('@/lib/support-contacts', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/support-contacts')>();
  h.contacts.mockImplementation(actual.getSupportContacts);
  return { getSupportContacts: h.contacts };
});
vi.mock('@/actions/free-start-drafts', () => ({ getFreeStartDraftAccount: h.account }));
vi.mock('@/lib/auth-client', () => ({ authClient: { useSession: h.session } }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => (key === 'loading' ? 'Duke u ngarkuar...' : key),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: h.replace }) }));
vi.mock('@/lib/tenant/tenant-hosts', () => ({ resolveTenantFromHost: h.host }));
// prettier-ignore
vi.mock('@/i18n/routing', () => ({ Link: () => null, redirect: vi.fn(), usePathname: vi.fn(), useRouter: vi.fn(), getPathname: vi.fn() }));
vi.mock('@/components/analytics/funnel-trackers', () => ({
  FunnelLandingTracker: (props: unknown) => h.funnel(props),
}));
vi.mock('./hero-section', () => ({ HeroSection: (props: unknown) => h.hero(props) }));
vi.mock('./free-start-intake-shell', () => ({
  FreeStartIntakeShell: (props: unknown) => h.intake(props),
}));

import { HomePageRuntime } from './home-page-runtime';

let intakeMountCount = 0;

function IntakeDraftFixture() {
  const [draft, setDraft] = useState('');
  useEffect(() => {
    intakeMountCount += 1;
  }, []);
  return (
    <input
      data-testid="intake-draft"
      onChange={event => setDraft(event.target.value)}
      value={draft}
    />
  );
}

function renderRuntime(defaultPublicTenantId: string | undefined) {
  const props = {
    defaultPublicTenantId,
    locale: 'sq',
    neutralOtpHost: 'front-door.localhost:3000',
    publicIntakeOpen: true,
    salesOpen: true,
    uiV2Enabled: true,
  } as Parameters<typeof HomePageRuntime>[0];
  return render(<HomePageRuntime {...props} />);
}

describe('HomePageRuntime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.session.mockReturnValue({ data: null });
    h.account.mockResolvedValue({ ok: false, code: 'authRequired' });
    h.host.mockReturnValue('tenant_al');
    h.intake.mockImplementation(() => null);
    intakeMountCount = 0;
  });

  it('preserves the legacy authenticated redirect when UI V2 is disabled', async () => {
    h.session.mockReturnValue({ data: { user: { id: 'user-1', role: 'member' } } });
    render(
      <HomePageRuntime
        countryTenantId={null}
        defaultPublicTenantId="tenant_ks"
        locale="sq"
        neutralOtpHost="front-door.localhost:3000"
        publicIntakeOpen
        salesOpen
        uiV2Enabled={false}
      />
    );
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/sq/member'));
    expect(h.replace).toHaveBeenCalledOnce();
  });

  it.each([true, false])(
    'hides both intake mounts when closed with session pending %s',
    pending => {
      h.session.mockReturnValue({ data: null, isPending: pending });
      render(
        <HomePageRuntime
          countryTenantId={null}
          defaultPublicTenantId="tenant_ks"
          locale="sq"
          neutralOtpHost="front-door.localhost:3000"
          publicIntakeOpen={false}
          salesOpen
          uiV2Enabled
        />
      );
      expect(h.intake).not.toHaveBeenCalled();
      expect(h.hero).toHaveBeenLastCalledWith(
        expect.objectContaining({ publicIntakeOpen: false, secondaryHref: undefined })
      );
    }
  );

  it('keeps public entry available without tracking while the session is pending', async () => {
    h.session.mockReturnValue({ data: null, isPending: true });
    renderRuntime('tenant_ks');
    expect(screen.getByRole('status', { name: 'Duke u ngarkuar...' })).toHaveAttribute(
      'aria-busy',
      'true'
    );
    await waitFor(() => {
      expect(h.hero).toHaveBeenLastCalledWith({
        locale: 'sq',
        primaryHref: '/help-now',
        publicIntakeOpen: true,
        secondaryHref: '#free-start-intake',
      });
      expect(h.contacts).toHaveBeenLastCalledWith({ locale: 'sq', tenantId: 'tenant_al' });
      expect(h.intake).toHaveBeenLastCalledWith({
        continueHref: '/pricing',
        draftAccount: null,
        locale: 'sq',
        neutralOtpHost: 'front-door.localhost:3000',
        neutralOtpTenantId: 'tenant_ks',
        onVerifiedOwner: expect.any(Function),
        publicEntryEnabled: true,
        tenantId: 'tenant_al',
      });
    });
    expect(h.funnel).not.toHaveBeenCalled();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it('settles an anonymous pending session without disturbing rendered public entry', async () => {
    // A fresh element per render keeps React from bailing out on identical props.
    const runtime = () => (
      <HomePageRuntime
        countryTenantId={null}
        defaultPublicTenantId="tenant_ks"
        locale="sq"
        neutralOtpHost="front-door.localhost:3000"
        publicIntakeOpen
        salesOpen
        uiV2Enabled
      />
    );
    h.intake.mockImplementation(() => <IntakeDraftFixture />);
    h.session.mockReturnValue({ data: null, isPending: true });
    const { rerender } = render(runtime());

    const pendingStatus = screen.getByRole('status', { name: 'Duke u ngarkuar...' });
    expect(pendingStatus).toHaveAttribute('aria-busy', 'true');
    expect(pendingStatus).toHaveTextContent('Duke u ngarkuar...');
    // No decorative node may occupy layout above the already usable hero.
    expect(pendingStatus.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(h.funnel).not.toHaveBeenCalled();

    const draft = screen.getByTestId('intake-draft');
    draft.focus();
    fireEvent.change(draft, { target: { value: 'Besa' } });
    expect(draft).toHaveValue('Besa');
    const pendingHeroProps = h.hero.mock.lastCall?.[0];
    const pendingIntakeProps = h.intake.mock.lastCall?.[0] as Record<string, unknown>;

    h.session.mockReturnValue({ data: null, isPending: false });
    rerender(runtime());

    await waitFor(() =>
      expect(h.funnel).toHaveBeenLastCalledWith({
        locale: 'sq',
        tenantId: 'tenant_al',
        uiV2Enabled: true,
      })
    );
    expect(screen.queryByTestId('public-entry-session-skeleton')).toBeNull();
    expect(screen.queryByRole('status', { name: 'Duke u ngarkuar...' })).toBeNull();
    expect(screen.getByTestId('intake-draft')).toBe(draft);
    expect(draft).toHaveValue('Besa');
    expect(draft).toHaveFocus();
    expect(intakeMountCount).toBe(1);
    expect(h.hero).toHaveBeenLastCalledWith(pendingHeroProps);
    // Every settled prop still matches the pending render exactly; only the newly accepted
    // ownership callback is a fresh closure per render, by design.
    expect(h.intake).toHaveBeenLastCalledWith({
      ...pendingIntakeProps,
      onVerifiedOwner: expect.any(Function),
    });
    expect(pendingIntakeProps).toMatchObject({ publicEntryEnabled: true, tenantId: 'tenant_al' });
    expect(h.replace).not.toHaveBeenCalled();
  });

  it('AX2 keeps distinct host authority out of the neutral OTP hint', async () => {
    renderRuntime('tenant_ks');
    await waitFor(() => {
      expect(h.funnel).toHaveBeenLastCalledWith({
        locale: 'sq',
        tenantId: 'tenant_al',
        uiV2Enabled: true,
      });
      expect(h.hero).toHaveBeenLastCalledWith({
        locale: 'sq',
        primaryHref: '/help-now',
        publicIntakeOpen: true,
        secondaryHref: '#free-start-intake',
      });
      expect(h.contacts).toHaveBeenLastCalledWith({ locale: 'sq', tenantId: 'tenant_al' });
      expect(h.intake).toHaveBeenLastCalledWith({
        continueHref: '/pricing',
        draftAccount: null,
        locale: 'sq',
        neutralOtpHost: 'front-door.localhost:3000',
        neutralOtpTenantId: 'tenant_ks',
        onVerifiedOwner: expect.any(Function),
        publicEntryEnabled: true,
        tenantId: 'tenant_al',
      });
    });
  });

  it('AX2 keeps distinct session authority in legacy consumers only', async () => {
    h.session.mockReturnValue({
      data: { user: { id: 'user-1', role: 'member', tenantId: 'tenant_mk' } },
    });
    renderRuntime('tenant_ks');
    await waitFor(() => {
      expect(h.hero).toHaveBeenLastCalledWith({
        locale: 'sq',
        primaryHref: '/member',
        publicIntakeOpen: true,
        secondaryHref: '/member/claims/new',
      });
      expect(h.contacts).toHaveBeenLastCalledWith({ locale: 'sq', tenantId: 'tenant_mk' });
      expect(h.intake).toHaveBeenLastCalledWith({
        continueHref: '/member/claims/new',
        draftAccount: {
          emailVerified: false,
          expectedContext: { ownerUserId: 'user-1', tenantId: 'tenant_mk' },
        },
        locale: 'sq',
        neutralOtpHost: 'front-door.localhost:3000',
        neutralOtpTenantId: 'tenant_ks',
        onVerifiedOwner: expect.any(Function),
        publicEntryEnabled: false,
        tenantId: 'tenant_mk',
      });
    });
  });

  it('AX2 fails closed without falling back when the required hint is unsafely omitted', async () => {
    h.session.mockReturnValue({
      data: { user: { id: 'user-1', role: 'member', tenantId: 'tenant_mk' } },
    });
    renderRuntime(undefined);
    await waitFor(() =>
      expect(h.intake).toHaveBeenLastCalledWith(
        expect.objectContaining({ neutralOtpTenantId: undefined, tenantId: 'tenant_mk' })
      )
    );
    expect(h.contacts).toHaveBeenLastCalledWith({ locale: 'sq', tenantId: 'tenant_mk' });
    expect(h.contacts).not.toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant_ks' }));
    expect(h.funnel).not.toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant_ks' }));
  });

  it('ends a visitor page with the contact of the country, without a guess at Viber', () => {
    const props = {
      countryTenantId: null,
      defaultPublicTenantId: 'tenant_ks',
      locale: 'sq',
      neutralOtpHost: null,
      publicIntakeOpen: false,
      salesOpen: false,
      uiV2Enabled: true,
    } as const;
    // Before the host is known, as the server renders it: no market's own channel yet.
    const unknown = renderToString(<HomePageRuntime {...props} />);
    expect(unknown).toContain('public-help-whatsapp');
    expect(unknown).not.toContain('public-help-viber');
    const known = renderToString(<HomePageRuntime {...props} countryTenantId="tenant_ks" />);
    expect(known).toContain('public-help-viber');
    expect(
      renderToString(<HomePageRuntime {...props} countryTenantId="tenant_mk" />)
    ).not.toContain('public-help-viber');

    h.session.mockReturnValue({ data: { user: { id: 'user-1', role: 'member' } } });
    render(<HomePageRuntime {...props} />);
    expect(screen.queryByTestId('public-help-card')).toBeNull();
  });
});
