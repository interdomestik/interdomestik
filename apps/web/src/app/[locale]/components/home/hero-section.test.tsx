import type { ReactNode } from 'react';
import deHeroMessages from '@/messages/de/hero.json';
import dePricingMessages from '@/messages/de/pricing.json';
import enHeroMessages from '@/messages/en/hero.json';
import enPricingMessages from '@/messages/en/pricing.json';
import mkHeroMessages from '@/messages/mk/hero.json';
import mkPricingMessages from '@/messages/mk/pricing.json';
import sqHeroMessages from '@/messages/sq/hero.json';
import sqPricingMessages from '@/messages/sq/pricing.json';
import srHeroMessages from '@/messages/sr/hero.json';
import srPricingMessages from '@/messages/sr/pricing.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HeroSection } from './hero-section';
import { MEMBER_CASES } from './hero-section.test-data';
import { takePendingPublicEntryIntent } from './public-entry-intent';
import { PublicHomeScope } from './public-home-sales';

const { getPathname, mockState } = vi.hoisted(() => ({
  getPathname: vi.fn(({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`),
  mockState: { locale: 'sq' as 'sq' | 'en' | 'mk' | 'sr' | 'de' },
}));

const heroMessagesByLocale = {
  sq: sqHeroMessages.hero,
  en: enHeroMessages.hero,
  mk: mkHeroMessages.hero,
  sr: srHeroMessages.hero,
  de: deHeroMessages.hero,
};

const pricingMessagesByLocale = {
  sq: sqPricingMessages.pricing,
  en: enPricingMessages.pricing,
  mk: mkPricingMessages.pricing,
  sr: srPricingMessages.pricing,
  de: dePricingMessages.pricing,
};

vi.mock('next-intl', () => ({
  useLocale: () => mockState.locale,
  useTranslations: createUseTranslationsMock(() => ({
    hero: heroMessagesByLocale[mockState.locale],
    pricing: pricingMessagesByLocale[mockState.locale],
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
        name: 'Ndihmë pas një dëmi',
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
      expect(
        within(view)
          .getAllByRole('listitem')
          .map(item => item.textContent)
      ).toEqual([
        `1${copy.open}${copy.openHint}`,
        `2${copy.evidence}${copy.evidenceHint}`,
        `3${copy.follow}${copy.followHint}`,
      ]);
      expect(within(view).getByText(copy.intro)).toBeVisible();
      expect(within(view).getByText(copy.freeGuidance)).toBeVisible();
      expect(view.querySelector('svg[viewBox="0 0 336 116"]')).toHaveAttribute(
        'aria-hidden',
        'true'
      );
      const review = screen.getByTestId('public-home-review');
      expect(review.closest('details')).not.toHaveAttribute('open');
      expect(within(view).getByText(copy.reviewBody)).not.toBeVisible();
      const visible = view.cloneNode(true) as HTMLElement;
      visible.querySelectorAll('details > :not(summary)').forEach(node => node.remove());
      const textNodes = document.createTreeWalker(visible, NodeFilter.SHOW_TEXT);
      const words = /[\p{L}\p{N}]+/gu;
      const labels = [
        heroMessagesByLocale[locale].publicEntry.after.title,
        heroMessagesByLocale[locale].story.services.title,
        heroMessagesByLocale[locale].story.membership.title,
        heroMessagesByLocale[locale].publicEntry.helpTitle,
      ];
      while (textNodes.nextNode()) labels.push(textNodes.currentNode.textContent ?? '');
      // The owner approved this copy (69 words in sq, 70 in mk); the agreed limit of the public home is 180.
      expect((labels.join(' ').match(words) ?? []).length).toBeLessThanOrEqual(80);
      fireEvent.click(review);
      expect(within(view).getByText(copy.reviewBody)).toBeVisible();
    }
  );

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
      const { name } = pricingMessagesByLocale.sq.standard;
      expect(screen.getByText(`${name} · 20 €/vit`)).toBeVisible();
      expect(screen.getByTestId('public-home-view')).not.toHaveTextContent(/undefined\s*\/vit/);
      const action = screen.getByTestId('public-home-accident');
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
