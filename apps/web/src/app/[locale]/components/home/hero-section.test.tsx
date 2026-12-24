import type { ReactNode } from 'react';
import enHeroMessages from '@/messages/en/hero.json';
import mkHeroMessages from '@/messages/mk/hero.json';
import sqHeroMessages from '@/messages/sq/hero.json';
import srHeroMessages from '@/messages/sr/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HeroSection } from './hero-section';

const { getPathname, mockState } = vi.hoisted(() => ({
  getPathname: vi.fn(({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`),
  mockState: { locale: 'sq' as 'sq' | 'en' | 'mk' | 'sr' },
}));

const heroMessagesByLocale = {
  sq: sqHeroMessages.hero,
  en: enHeroMessages.hero,
  mk: mkHeroMessages.hero,
  sr: srHeroMessages.hero,
};

vi.mock('next-intl', () => ({
  useLocale: () => mockState.locale,
  useTranslations: createUseTranslationsMock(() => ({
    hero: heroMessagesByLocale[mockState.locale],
  })),
}));

vi.mock('@/i18n/routing', () => ({
  getPathname,
  routing: {
    locales: ['sq', 'en', 'mk', 'sr'] as const,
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

const MEMBER_CASES = [
  {
    locale: 'sq',
    primaryLabel: 'Hapni hapësirën time',
    secondaryLabel: 'Nisni një rast të ri',
    primaryHref: '/sq/member',
    secondaryHref: '/sq/member/claims/new',
  },
  {
    locale: 'en',
    primaryLabel: 'Open my member space',
    secondaryLabel: 'Start a new case',
    primaryHref: '/en/member',
    secondaryHref: '/en/member/claims/new',
  },
  {
    locale: 'mk',
    primaryLabel: 'Отворете го мојот простор',
    secondaryLabel: 'Започнете нов случај',
    primaryHref: '/mk/member',
    secondaryHref: '/mk/member/claims/new',
  },
  {
    locale: 'sr',
    primaryLabel: 'Otvorite moj prostor',
    secondaryLabel: 'Pokrenite novi slučaj',
    primaryHref: '/sr/member',
    secondaryHref: '/sr/member/claims/new',
  },
] as const;

describe('HeroSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.locale = 'sq';
  });

  it('opens with who we are, then the free first look, then what happens after an accident', () => {
    render(<HeroSection publicIntakeOpen locale="sq" />);
    const hero = screen.getByTestId('public-entry-hero');
    expect(
      within(hero).getByRole('heading', {
        level: 1,
        name: 'Në krahun tuaj, para dhe pas dëmit.',
      })
    ).toBeInTheDocument();
    expect(
      within(hero)
        .getAllByRole('heading', { level: 2 })
        .map(heading => heading.textContent)
    ).toEqual(['Siguruesi ju bëri një ofertë?', 'Pas aksidentit', 'Që sot, si anëtar']);
    expect(hero).toHaveTextContent('Shikimi i parë është falas për të gjithë');
    expect(hero).toHaveTextContent('Për anëtarët: krahasim i plotë');
    expect(hero).toHaveTextContent('Shumë apo rezultat nuk premtohet.');
    // One truth about sending: the offer asks to write, because nothing can be sent yet.
    const offer = within(hero).getByTestId('public-offer');
    expect(offer).toHaveTextContent('Na shkruani për ofertën.');
    expect(offer).not.toHaveTextContent('Dërgoni');
    expect(within(hero).getByTestId('public-offer-action')).toHaveAttribute('href', '#contact-us');
    expect(within(hero).getByTestId('public-entry-after-shortcut')).toHaveAttribute(
      'href',
      '#after-accident'
    );
    expect(within(hero).getByTestId('public-entry-situations')).toBeInTheDocument();
    expect(within(hero).queryByTestId('public-help-card')).toBeNull();
    expect(hero.querySelector('a[href*="/pricing"]')).toBeNull();
    expect(hero).toHaveTextContent('Ju vendosni kur dërgohen të dhënat.');
    expect(
      within(hero).queryByText(/udhëzime praktike|4\.9|8[.,]500|100\s?%|24\/7/i)
    ).not.toBeInTheDocument();
  });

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
