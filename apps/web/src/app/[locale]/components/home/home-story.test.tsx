import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';

import de from '@/messages/de/hero.json';
import en from '@/messages/en/hero.json';
import mk from '@/messages/mk/hero.json';
import sq from '@/messages/sq/hero.json';
import sr from '@/messages/sr/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';

const catalogs = { de, en, mk, sq, sr };
type Locale = keyof typeof catalogs;
const active = vi.hoisted(() => ({ locale: 'sq' as string }));

vi.mock('next-intl', () => ({
  useLocale: () => active.locale,
  useTranslations: createUseTranslationsMock(() => {
    const locale = active.locale as Locale;
    return {
      ...catalogs[locale],
      nav: navByLocale[locale],
      pricing: pricingMessagesByLocale[locale],
    };
  }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

import { navByLocale, pricingMessagesByLocale } from './hero-section.test-data';
import { HeroSection } from './hero-section';
import { HomeStory } from './home-story';

const LOCALES = Object.keys(catalogs) as Locale[];
const STATES = [true, false] as const;
const CASES = LOCALES.flatMap(locale => STATES.map(salesOpen => ({ locale, salesOpen })));
const unavailablePromises: Record<Locale, RegExp> = {
  sq: /krahasim(?:i|in)? (?:i plotë|me shkrim)|(?:shikim|shqyrtim|rishikim)(?:i|in)? (?:i |të )?parë[^.!?]*falas|falas[^.!?]*(?:shikim|shqyrtim|rishikim)(?:i|in)? (?:i |të )?parë|(?:vlerësim|konsultim)(?:i|in| të)? falas/iu,
  mk: /(?:целосна|писмена) споредба|споредба во писмена форма|првиот преглед[^.!?]*бесплат|бесплат\p{L}* (?:прв\p{L}* )?(?:преглед|процен\p{L}*|консултација)/iu,
  en: /(?:full|complete|written) comparison|comparison in writing|first (?:look|review)[^.!?]*\bfree\b|\bfree (?:first |initial )?(?:look|review|assessment|evaluation|consultation)\b/iu,
  de: /(?:vollständig|schriftlich)\p{L}* Vergleich|Vergleich in Schriftform|erste\p{L}* (?:Durchsicht|Prüfung)[^.!?]*kostenlos|kostenlos\p{L}* (?:erste\p{L}* )?(?:Durchsicht|Prüfung|Bewertung|Einschätzung|Beratung)|kostenlos\p{L}* Erst(?:prüfung|bewertung|beratung)/iu,
  sr: /(?:potpun\p{L}*|pisan\p{L}*|pismen\p{L}*) poređen\p{L}*|poređenje u pisanom obliku|prvi pregled[^.!?]*besplat|besplat\p{L}* (?:prv\p{L}* )?(?:pregled|procen\p{L}*|konsultacij\p{L}*)/iu,
};

function renderStory(locale: Locale, salesOpen: boolean) {
  active.locale = locale;
  render(<HomeStory salesOpen={salesOpen} />);
  for (const id of ['public-home-services', 'public-home-membership']) {
    const summary = screen.getByTestId(id);
    expect(summary.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(summary);
    expect(summary.closest('details')).toHaveAttribute('open');
  }
  return { copy: catalogs[locale].hero.story, story: screen.getByTestId('home-story') };
}

const links = (story: HTMLElement) =>
  within(story)
    .getAllByRole('link')
    .map(link => [link.textContent, link.getAttribute('href')]);

describe('HomeStory', () => {
  it.each(CASES)('keeps one order in $locale while sales are open: $salesOpen', args => {
    const { copy, story } = renderStory(args.locale, args.salesOpen);
    const headings = within(story).getAllByRole('heading', { level: 2 });
    expect(headings.map(heading => heading.textContent)).toEqual([
      catalogs[args.locale].hero.publicEntry.offer.title,
      copy.services.title,
      copy.membership.title,
      copy.free.title,
      copy.steps.title,
      copy.trust.title,
      copy.questions.title,
    ]);
  });

  it('keeps the office contact informational and sends nothing', () => {
    const { story } = renderStory('sq', false);
    const offer = within(story).getByTestId('public-offer');
    expect(offer).toHaveTextContent('Përgjigjemi gjatë orarit të punës.');
    expect(offer).not.toHaveTextContent('Shikimi i parë është falas për të gjithë');
    expect(offer).toHaveTextContent('Ofrojmë vetëm orientim për vlerësimin.');
    expect(offer).toHaveTextContent('Shumë apo rezultat nuk premtohet.');
    expect(offer).toHaveTextContent('Na shkruani nëse keni pyetje');
    expect(offer).not.toHaveTextContent('Dërgoni');
    expect(within(offer).getByTestId('public-offer-action')).toHaveAttribute('href', '#contact-us');
  });

  it.each(CASES)(
    'shows guidance without offering an assessment or comparison in $locale (sales $salesOpen)',
    ({ locale, salesOpen }) => {
      active.locale = locale;
      const { container } = render(
        <>
          <HeroSection locale={locale} publicIntakeOpen />
          <HomeStory salesOpen={salesOpen} />
        </>
      );
      for (const summary of container.querySelectorAll('details > summary')) {
        fireEvent.click(summary);
      }
      const assessment = navByLocale[locale].publicHome.benefits.services.s04;
      expect(
        screen.getByText(assessment.description, { selector: '#benefit-s04 p' })
      ).toBeVisible();
      expect(screen.getByTestId('public-offer')).toBeVisible();
      expect(screen.getByTestId('home-free')).toBeVisible();
      expect(container).not.toHaveTextContent(unavailablePromises[locale]);
    }
  );

  it.each(CASES)('puts the legal basis before the other services: $locale $salesOpen', args => {
    const { copy, story } = renderStory(args.locale, args.salesOpen);
    const services = within(story).getByTestId('home-services');
    expect(
      within(services)
        .getAllByRole('heading', { level: 3 })
        .map(heading => heading.textContent)
    ).toEqual([copy.services.legal.title, copy.services.assist.title, copy.services.further.title]);
    expect(services.querySelectorAll('details')).toHaveLength(8);
    expect(services.querySelectorAll('details[open]')).toHaveLength(0);
  });

  it('leads to the membership only while sales are open', () => {
    const { copy, story } = renderStory('sq', true);
    const prices = links(story).filter(([, href]) => href === '/pricing');
    expect(prices).toEqual([[copy.membership.action, '/pricing']]);
    expect(story).not.toHaveTextContent(copy.membership.closedNote);
  });

  it('offers a question, sign-in and the guidance while sales are closed', () => {
    const { copy, story } = renderStory('mk', false);
    expect(links(story)).toEqual([
      [mk.hero.publicEntry.offer.action, '#contact-us'],
      [copy.services.legal.action, '#contact-us'],
      [copy.membership.askAction, '#contact-us'],
      [copy.membership.memberAction, '/login'],
      [copy.free.action, '/help-now'],
    ]);
    expect(story).toHaveTextContent(copy.membership.closedNote);
  });

  it.each(LOCALES)('promises no amount, share, price or response time in %s', locale => {
    const text = JSON.stringify(catalogs[locale].hero.story);
    expect(text).not.toMatch(/\d|%|€|24\/7/u);
  });

  it.each(LOCALES)('keeps the offer and its steps free of 24/7 and of amounts in %s', locale => {
    const { offer, step, today, after } = catalogs[locale].hero.publicEntry;
    expect(JSON.stringify({ offer, step, today, after })).not.toMatch(/\d|%|€/u);
  });
});
