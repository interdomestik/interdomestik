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
  useTranslations: createUseTranslationsMock(() => {
    const locale = active.locale as Locale;
    return { ...catalogs[locale], nav: navByLocale[locale] };
  }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

import { navByLocale } from './hero-section.test-data';
import { HomeStory } from './home-story';

const LOCALES = Object.keys(catalogs) as Locale[];
const STATES = [true, false] as const;
const CASES = LOCALES.flatMap(locale => STATES.map(salesOpen => ({ locale, salesOpen })));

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
    expect(offer).toHaveTextContent('Krahasimi i plotë kërkon anëtarësi aktive para dëmit.');
    expect(offer).toHaveTextContent('Shumë apo rezultat nuk premtohet.');
    expect(offer).toHaveTextContent('Na shkruani nëse keni pyetje');
    expect(offer).not.toHaveTextContent('Dërgoni');
    expect(within(offer).getByTestId('public-offer-action')).toHaveAttribute('href', '#contact-us');
  });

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
