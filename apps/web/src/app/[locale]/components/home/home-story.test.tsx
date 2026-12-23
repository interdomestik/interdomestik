import { render, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';

import de from '@/messages/de/homeStory.json';
import en from '@/messages/en/homeStory.json';
import mk from '@/messages/mk/homeStory.json';
import sq from '@/messages/sq/homeStory.json';
import sr from '@/messages/sr/homeStory.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';

const catalogs = { de, en, mk, sq, sr };
type Locale = keyof typeof catalogs;
const active = vi.hoisted(() => ({ locale: 'sq' as string }));

vi.mock('next-intl', () => ({
  useTranslations: createUseTranslationsMock(() => catalogs[active.locale as Locale]),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

import { HomeStory } from './home-story';

const LOCALES = Object.keys(catalogs) as Locale[];
const STATES = [true, false] as const;
const CASES = LOCALES.flatMap(locale => STATES.map(salesOpen => ({ locale, salesOpen })));

function renderStory(locale: Locale, salesOpen: boolean) {
  active.locale = locale;
  render(<HomeStory salesOpen={salesOpen} />);
  return { copy: catalogs[locale].homeStory, story: screen.getByTestId('home-story') };
}

describe('HomeStory', () => {
  it.each(CASES)('keeps one order in $locale while sales are open: $salesOpen', args => {
    const { copy, story } = renderStory(args.locale, args.salesOpen);
    const state = args.salesOpen ? 'open' : 'closed';
    const headings = within(story).getAllByRole('heading', { level: 2 });
    expect(headings.map(heading => heading.textContent)).toEqual([
      copy.benefits.title,
      copy.steps[state].title,
      copy.membership.title,
      copy.trust.title,
      copy.questions.title,
      copy.closing[state].title,
    ]);
  });

  it.each(CASES)('says at the first step that flights open no case: $locale $salesOpen', args => {
    const { copy } = renderStory(args.locale, args.salesOpen);
    const [first, ...others] = within(screen.getByTestId('home-steps')).getAllByRole('listitem');
    const limit = copy.steps[args.salesOpen ? 'open' : 'closed'].first.flights;
    expect(first).toHaveTextContent(limit);
    for (const step of others) expect(step).not.toHaveTextContent(limit);
  });

  it('states the reviewed flight limit word for word', () => {
    const limits = (['open', 'closed'] as const).flatMap(state => [
      sq.homeStory.steps[state].first.flights,
      mk.homeStory.steps[state].first.flights,
    ]);
    const albanian =
      'Për fluturimet e vonuara ose të anuluara ofrojmë vetëm udhëzime falas. Aktualisht nuk hapim raste për to.';
    const macedonian =
      'За одложени или откажани летови нудиме само бесплатни упатства. Во моментов не отвораме случаи за нив.';
    expect(limits).toEqual([albanian, macedonian, albanian, macedonian]);
  });

  it('leads to the membership only while sales are open', () => {
    const { copy, story } = renderStory('sq', true);
    const prices = within(story)
      .getAllByRole('link')
      .filter(link => link.getAttribute('href') === '/pricing');
    expect(prices.map(link => link.textContent)).toEqual([
      copy.membership.action,
      copy.closing.open.action,
    ]);
    expect(story).not.toHaveTextContent(copy.membership.closedNote);
  });

  it('offers sign-in and the guidance while sales are closed', () => {
    const { copy, story } = renderStory('mk', false);
    const links = within(story)
      .getAllByRole('link')
      .map(link => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      [copy.membership.memberAction, '/login'],
      [copy.closing.closed.action, '#choose-situation'],
      [copy.closing.contact, '#contact-us'],
    ]);
    expect(story).toHaveTextContent(copy.membership.closedNote);
  });

  it.each(LOCALES)('promises no amount, share, price or response time in %s', locale => {
    const text = JSON.stringify(catalogs[locale]);
    expect(text).not.toMatch(/\d|%|€|24\/7/u);
  });
});
