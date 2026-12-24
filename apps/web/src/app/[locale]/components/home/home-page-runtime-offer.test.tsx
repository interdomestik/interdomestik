import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  hero: vi.fn((_: unknown) => null),
  intake: vi.fn((_: unknown) => null),
  session: vi.fn(),
}));
vi.mock('@/actions/free-start-drafts', () => ({ getFreeStartDraftAccount: vi.fn() }));
vi.mock('@/lib/auth-client', () => ({ authClient: { useSession: h.session } }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/lib/tenant/tenant-hosts', () => ({ resolveTenantFromHost: () => 'tenant_ks' }));
vi.mock('@/components/analytics/funnel-trackers', () => ({ FunnelLandingTracker: () => null }));
vi.mock('./free-start-intake-shell/use-account-draft-presentation', () => ({
  useAccountDraftPresentation: () => null,
}));
vi.mock('./hero-section', () => ({ HeroSection: (props: unknown) => h.hero(props) }));
vi.mock('./free-start-intake-shell', () => ({
  FreeStartIntakeShell: (props: unknown) => h.intake(props),
}));

import { HomePageRuntime } from './home-page-runtime';

describe('HomePageRuntime and the public offer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.session.mockReturnValue({ data: null });
  });

  it('keeps the rest of the page for a visitor and leaves it out for a signed-in person', () => {
    const page = () => (
      <HomePageRuntime
        countryTenantId={null}
        defaultPublicTenantId="tenant_ks"
        locale="sq"
        neutralOtpHost={null}
        publicIntakeOpen={false}
        salesOpen={false}
        story={<p>story</p>}
        uiV2Enabled
      />
    );
    const { rerender } = render(page());
    expect(screen.getByText('story')).toBeInTheDocument();
    h.session.mockReturnValue({ data: null, isPending: true });
    rerender(page());
    expect(screen.getByText('story')).toBeInTheDocument();
    h.session.mockReturnValue({ data: { user: { id: 'user-1', role: 'member' } } });
    rerender(page());
    expect(screen.queryByText('story')).toBeNull();
  });

  it.each([
    { role: null, salesOpen: true, href: '/pricing' },
    { role: null, salesOpen: false, href: '/login' },
    { role: 'member', salesOpen: false, href: '/member/claims/new' },
    { role: 'promoter', salesOpen: true, href: '/pricing' },
    { role: 'promoter', salesOpen: false, href: '/help-now' },
  ])(
    'continues to $href for role $role while sales are open: $salesOpen',
    ({ href, role, salesOpen }) => {
      h.session.mockReturnValue({ data: role ? { user: { id: 'user-1', role } } : null });
      render(
        <HomePageRuntime
          countryTenantId={null}
          defaultPublicTenantId="tenant_ks"
          locale="sq"
          neutralOtpHost={null}
          publicIntakeOpen
          salesOpen={salesOpen}
          uiV2Enabled
        />
      );
      expect(h.intake).toHaveBeenLastCalledWith(expect.objectContaining({ continueHref: href }));
      // The hero link promises a new case; the help page starts none.
      if (href === '/help-now')
        expect(h.hero).toHaveBeenLastCalledWith(
          expect.objectContaining({ secondaryHref: undefined })
        );
    }
  );

  it('names the office of the admitted country from the first server render', () => {
    const html = renderToString(
      <HomePageRuntime
        countryTenantId="tenant_mk"
        defaultPublicTenantId="tenant_ks"
        locale="sq"
        neutralOtpHost={null}
        publicIntakeOpen
        salesOpen
        uiV2Enabled
      />
    );
    // The card at the end of the page carries the office; the language does not decide it.
    expect(html).toContain('href="https://wa.me/38970337140"');
    expect(html).not.toContain('38349900600');
    expect(html).not.toContain('public-help-viber');
  });

  it('ends a visitor page with the contact card, without a guess at Viber', () => {
    const page = (countryTenantId: string | null) => (
      <HomePageRuntime
        countryTenantId={countryTenantId}
        defaultPublicTenantId="tenant_ks"
        locale="sq"
        neutralOtpHost={null}
        publicIntakeOpen={false}
        salesOpen={false}
        uiV2Enabled
      />
    );
    // Before the host is known, as the server renders it: no market's own channel yet.
    const unknown = renderToString(page(null));
    expect(unknown).toContain('public-help-whatsapp');
    expect(unknown).not.toContain('public-help-viber');
    expect(renderToString(page('tenant_ks'))).toContain('public-help-viber');

    h.session.mockReturnValue({ data: { user: { id: 'user-1', role: 'member' } } });
    render(page('tenant_ks'));
    expect(screen.queryByTestId('public-help-card')).toBeNull();
  });
});
