import { completeFreeStartIntake } from '@/test/free-start-organizer-harness';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A staging host: the server admits its country, the browser cannot name it from the host.
const h = vi.hoisted(() => ({
  generatePack: vi.fn(),
  session: vi.fn(),
  submitIntake: vi.fn(),
}));

vi.mock('next-intl', async () => {
  const { createFreeStartTranslationsMock } = await import('@/test/free-start-organizer-harness');
  return createFreeStartTranslationsMock(() => 'en');
});
vi.mock('@/i18n/routing', async () => {
  const { createRoutingLinkMock } = await import('@/test/free-start-organizer-harness');
  return createRoutingLinkMock();
});
vi.mock('@/lib/analytics', async () => {
  const { createFreeStartAnalyticsMock } = await import('@/test/free-start-organizer-harness');
  return createFreeStartAnalyticsMock(vi.fn());
});
vi.mock('@/actions/free-start.core', () => ({ submitFreeStartIntake: h.submitIntake }));
vi.mock('@/actions/claim-pack.core', () => ({ generateClaimPackAction: h.generatePack }));
vi.mock('@/actions/free-start-drafts', () => ({ getFreeStartDraftAccount: vi.fn() }));
vi.mock('@/lib/auth-client', () => ({ authClient: { useSession: h.session } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/lib/tenant/tenant-hosts', () => ({ resolveTenantFromHost: () => null }));
vi.mock('@/components/analytics/funnel-trackers', () => ({ FunnelLandingTracker: () => null }));
vi.mock('./free-start-intake-shell/use-account-draft-presentation', () => ({
  useAccountDraftPresentation: () => null,
}));
vi.mock('./hero-section', () => ({ HeroSection: () => null }));
vi.mock('./public-help-card', () => ({ PublicHelpSection: () => null }));

import { HomePageRuntime } from './home-page-runtime';

const KOSOVO = 'tel:+38349900600';
const NORTH_MACEDONIA = 'tel:+38970337140';
const PREPARATIONS = {
  pending: () => new Promise(() => {}),
  failed: () => Promise.resolve({ success: false, error: 'no', code: 'GENERATION_FAILED' }),
} as const;

async function callLinks(countryTenantId: string, locale: string) {
  render(
    <HomePageRuntime
      countryTenantId={countryTenantId}
      defaultPublicTenantId="tenant_ks"
      locale={locale}
      neutralOtpHost={null}
      publicIntakeOpen
      salesOpen
      uiV2Enabled
    />
  );
  await completeFreeStartIntake(userEvent.setup(), 'en');
  const summary = screen.getByTestId('free-start-complete-pending-pack');
  return [...summary.querySelectorAll('a[href^="tel:"]')].map(link => link.getAttribute('href'));
}

describe('the call link of the guided intake', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.session.mockReturnValue({ data: null });
    h.submitIntake.mockResolvedValue({
      success: true,
      data: { claimCategory: 'property', desiredOutcome: 'repair', intakeIssue: 'water_damage' },
    });
  });

  it.each([
    { country: 'tenant_mk', locale: 'sq', office: NORTH_MACEDONIA, state: 'pending' as const },
    { country: 'tenant_mk', locale: 'sq', office: NORTH_MACEDONIA, state: 'failed' as const },
    { country: 'tenant_ks', locale: 'mk', office: KOSOVO, state: 'pending' as const },
    { country: 'tenant_ks', locale: 'mk', office: KOSOVO, state: 'failed' as const },
  ])(
    'calls the office of $country in $locale while the summary is $state',
    async ({ country, locale, office, state }) => {
      h.generatePack.mockImplementation(PREPARATIONS[state]);
      expect(await callLinks(country, locale)).toEqual([office]);
    }
  );

  it('keeps the own office for a signed-in member on another country host', async () => {
    h.session.mockReturnValue({
      data: { user: { id: 'user-1', role: 'member', tenantId: 'tenant_ks' } },
    });
    h.generatePack.mockImplementation(PREPARATIONS.failed);
    expect(await callLinks('tenant_mk', 'sq')).toEqual([KOSOVO]);
  });
});
