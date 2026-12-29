import type { ReactNode } from 'react';
import { formatPublicPlanPrice, PUBLIC_PLANS } from '@/lib/public-plans';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HeroSection } from './hero-section';
import {
  countVisibleHomeWords,
  countWordsOutsideBenefits,
  heroMessagesByLocale,
  MEMBER_CASES,
  pricingMessagesByLocale,
  navByLocale,
} from './hero-section.test-data';
import { takePendingPublicEntryIntent } from './public-entry-intent';
import { PublicHomeScope } from './public-home-sales';
const { getPathname, mockState } = vi.hoisted(() => ({
  getPathname: vi.fn(({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`),
  mockState: { locale: 'sq' as 'sq' | 'en' | 'mk' | 'sr' | 'de' },
}));

vi.mock('next-intl', () => ({
  useLocale: () => mockState.locale,
  useTranslations: createUseTranslationsMock(() => ({
    hero: heroMessagesByLocale[mockState.locale],
    pricing: pricingMessagesByLocale[mockState.locale],
    nav: navByLocale[mockState.locale],
  })),
}));

vi.mock('@/i18n/routing', () => ({
  getPathname,
  routing: {
    locales: ['sq', 'en', 'mk', 'sr', 'de'] as const,
    defaultLocale: 'sq' as const,
  },
  Link: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} data-client-link="true" {...props}>
      {children}
    </a>
  ),
}));

describe('HeroSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.locale = 'sq';
  });

  it('keeps the existing help, reassurance and emergency advice in a closed row', () => {
    render(<HeroSection publicIntakeOpen locale="sq" />);
    const hero = screen.getByTestId('public-entry-hero');
    expect(
      within(hero).getByRole('heading', {
        level: 1,
        name: 'Kur ju ndodh një dëm, nuk jeni vetëm.',
      })
    ).toBeInTheDocument();
    const shortcut = within(hero).getByTestId('public-entry-after-shortcut');
    expect(shortcut.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(shortcut);
    expect(shortcut.closest('details')).toHaveAttribute('open');
    expect(within(hero).getByRole('region', { name: 'Pas aksidentit' })).toHaveAttribute(
      'id',
      'after-accident'
    );
    expect(
      within(hero).getByRole('heading', { level: 2, name: 'Që sot, si anëtar' })
    ).toBeVisible();
    expect(within(hero).getByTestId('public-entry-situations')).toBeInTheDocument();
    expect(within(hero).queryByTestId('public-help-card')).toBeNull();
    // While sales are closed the prices can be read; the plans button is the only way to them here.
    const priceLinks = hero.querySelectorAll('a[href*="/pricing"]');
    expect(priceLinks).toHaveLength(1);
    expect(priceLinks[0]).toBe(within(hero).getByTestId('public-home-plans'));
    expect(hero).toHaveTextContent('Ju vendosni kur dërgohen të dhënat.');
    expect(
      within(hero).queryByText(/udhëzime praktike|4\.9|8[.,]500|100\s?%|24\/7/i)
    ).not.toBeInTheDocument();
  });

  it.each(Object.keys(heroMessagesByLocale) as (keyof typeof heroMessagesByLocale)[])(
    'shows three steps and a closed review row within the word limit in %s',
    locale => {
      mockState.locale = locale;
      render(<HeroSection publicIntakeOpen locale={locale} />);
      const view = screen.getByTestId('public-home-view');
      const copy = heroMessagesByLocale[locale].publicHome;
      expect(within(view).getByRole('heading', { level: 1 })).toHaveTextContent(copy.title);
      const steps = within(view).getByTestId('public-home-steps');
      expect(steps.closest('details')).not.toHaveAttribute('open');
      fireEvent.click(steps);
      expect(
        within(view)
          .getAllByRole('listitem')
          .map(item => item.textContent)
      ).toEqual([
        `1${copy.open}${copy.openHint}`,
        `2${copy.evidence}${copy.evidenceHint}`,
        `3${copy.follow}${copy.followHint}`,
      ]);
      fireEvent.click(steps);
      expect(within(view).getByText(copy.intro)).toBeVisible();
      expect(within(view).getByText(copy.assistance)).toBeVisible();
      expect(view.querySelector('img[loading="eager"]')).toHaveAttribute('alt', '');
      const review = screen.getByTestId('public-home-review');
      expect(review.closest('details')).not.toHaveAttribute('open');
      expect(within(view).getByText(copy.reviewBody)).not.toBeVisible();
      const { withEntries, withoutEntries } = countWordsOutsideBenefits(view, locale);
      expect(withEntries).toBeLessThanOrEqual(180);
      expect(withoutEntries).toBeLessThanOrEqual(80);
      const benefits = navByLocale[locale].publicHome.benefits;
      const region = within(view).getByRole('region', { name: benefits.title });
      expect(region.querySelectorAll('details > summary')).toHaveLength(10);
      for (const [code, service] of Object.entries(benefits.services)) {
        const row = region.querySelector<HTMLElement>(`#benefit-${code} > summary`)!;
        const sentence = 'summary' in service ? service.summary : service.description;
        const rendered = within(row).getByText(sentence);
        expect(rendered).toBeVisible();
        expect(countVisibleHomeWords(row), code).toBeLessThanOrEqual(26);
        expect(countVisibleHomeWords(rendered), code).toBeLessThanOrEqual(14);
      }
      fireEvent.click(review);
      expect(within(view).getByText(copy.reviewBody)).toBeVisible();
    }
  );

  it('marks unavailable services as informational disclosures without start actions', () => {
    render(<HeroSection publicIntakeOpen locale="sq" />);
    const benefits = screen.getByRole('region', { name: 'Çfarë përfitoni si anëtar i IDA-s?' });
    const outside = within(benefits).getByRole('region', { name: 'Jashtë pilotit' });
    expect(within(benefits).getByRole('radio', { name: 'Të gjitha · 10' })).toBeChecked();
    expect(benefits.querySelectorAll('details')).toHaveLength(10);
    expect(outside).toHaveTextContent('Këto shërbime nuk ofrohen në pilot.');
    expect(outside.querySelectorAll('details')).toHaveLength(6);
    expect(outside.querySelector('a, button, form, input, select, textarea')).toBeNull();
    const guidance = within(benefits).getByRole('region', { name: 'Orientim' });
    expect(guidance.querySelector('#benefit-s04 summary')).toHaveTextContent(
      'Vlerësimi i dëmit nga siguruesi'
    );
  });

  it('reveals an anchored disclosure on return without opening the other rows', () => {
    const url = window.location.href;
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    window.history.replaceState(null, '', '#home-review');
    try {
      render(
        <PublicHomeScope salesOpen={false}>
          <HeroSection publicIntakeOpen locale="sq" />
        </PublicHomeScope>
      );
      const review = screen.getByTestId('public-home-review');
      expect(review.closest('details')).toHaveAttribute('open');
      expect(
        screen.getByTestId('public-entry-after-shortcut').closest('details')
      ).not.toHaveAttribute('open');
      expect(scroll).toHaveBeenCalledOnce();
    } finally {
      Element.prototype.scrollIntoView = original;
      window.history.replaceState(null, '', url);
    }
  });

  it.each([
    { salesOpen: true, publicIntakeOpen: true, accident: '#free-start-intake' },
    {
      salesOpen: false,
      publicIntakeOpen: true,
      accident: '#free-start-intake',
    },
    {
      salesOpen: false,
      publicIntakeOpen: false,
      accident: '#vehicle-guidance',
    },
  ])(
    'uses the real plans and accident destinations with switches $salesOpen/$publicIntakeOpen',
    ({ salesOpen, publicIntakeOpen, accident }) => {
      render(
        <PublicHomeScope salesOpen={salesOpen}>
          <HeroSection publicIntakeOpen={publicIntakeOpen} locale="sq" />
        </PublicHomeScope>
      );
      expect(screen.getByTestId('public-home-plans')).toHaveAttribute('href', '/pricing');
      const pricing = createUseTranslationsMock(() => ({ pricing: pricingMessagesByLocale.sq }))(
        'pricing'
      );
      const expectedPlan = heroMessagesByLocale.sq.publicHome.annualPlan
        .replace('{name}', pricing(PUBLIC_PLANS.standard.nameKey))
        .replace('{price}', formatPublicPlanPrice('standard', 'sq'));
      expect(screen.getByTestId('public-home-price')).toHaveTextContent(
        expectedPlan.replace(/\s/gu, ' ')
      );
      expect(screen.getByTestId('public-home-view')).not.toHaveTextContent(/undefined\s*\/vit/);
      expect(screen.getByTestId('public-home-accident')).toHaveAttribute('href', '/help-now');
      fireEvent.click(screen.getByTestId('public-entry-after-shortcut'));
      const action = screen.getByTestId('public-entry-vehicle');
      expect(action).toHaveAttribute('href', accident);
      takePendingPublicEntryIntent();
      fireEvent.click(action);
      expect(takePendingPublicEntryIntent()).toBe(publicIntakeOpen ? 'vehicle' : null);
    }
  );

  it('keeps anonymous acquisition actions on the existing client Link contract', () => {
    render(<HeroSection publicIntakeOpen locale="sq" primaryHref="/help-now" />);

    const hero = screen.getByTestId('public-entry-hero');
    const situations = within(hero).getByTestId('public-entry-situations');
    expect(within(hero).queryByRole('link', { name: /Hapni hapësirën time/i })).toBeNull();
    expect(hero.querySelector('a[href="/member"], a[href="/sq/member"]')).toBeNull();
    expect(situations.querySelector('a[data-client-link="true"]')).not.toBeNull();
  });

  it.each(MEMBER_CASES)(
    'renders native locale-qualified member anchors for $locale',
    ({ locale, primaryLabel, secondaryLabel, primaryHref, secondaryHref }) => {
      mockState.locale = locale;
      render(
        <HeroSection
          publicIntakeOpen
          locale={locale}
          primaryHref="/member"
          secondaryHref="/member/claims/new"
        />
      );

      const hero = screen.getByTestId('public-entry-hero');
      const primary = within(hero).getByRole('link', { name: primaryLabel });
      const secondary = within(hero).getByRole('link', { name: secondaryLabel });
      expect(within(hero).getAllByRole('link')).toHaveLength(2);

      for (const [anchor, expectedHref] of [
        [primary, primaryHref],
        [secondary, secondaryHref],
      ] as const) {
        expect(anchor.tagName).toBe('A');
        expect(anchor).not.toHaveAttribute('data-client-link');
        expect(anchor).toHaveAttribute('href', expectedHref);
        expect(anchor).not.toHaveAttribute('target');
        expect(anchor).not.toHaveAttribute('download');
        expect(anchor).toHaveClass('min-h-12');
      }

      expect(primary.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(within(hero).queryByRole('button')).toBeNull();
      expect(within(hero).queryByTestId('public-entry-situations')).not.toBeInTheDocument();
      expect(getPathname).toHaveBeenCalledWith({ href: '/member', locale });
      expect(getPathname).toHaveBeenCalledWith({ href: '/member/claims/new', locale });
    }
  );

  it('uses the active locale when the optional locale prop is absent', () => {
    mockState.locale = 'en';
    render(<HeroSection publicIntakeOpen primaryHref="/member" />);

    const primary = screen.getByRole('link', { name: 'Open my member space' });
    expect(primary).toHaveAttribute('href', '/en/member');
    expect(primary).not.toHaveAttribute('data-client-link');
  });

  it('renders only the primary native anchor without a secondary destination', () => {
    mockState.locale = 'en';
    render(<HeroSection publicIntakeOpen locale="en" primaryHref="/member" />);

    const links = within(screen.getByTestId('public-entry-hero')).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/en/member');
    expect(links[0]).not.toHaveAttribute('data-client-link');
  });

  it('falls back to the active routing locale for an unsupported locale prop', () => {
    mockState.locale = 'mk';
    render(<HeroSection publicIntakeOpen locale="xx" primaryHref="/member" />);

    const primary = screen.getByRole('link', { name: 'Отворете го мојот простор' });
    expect(primary).toHaveAttribute('href', '/mk/member');
  });
});
