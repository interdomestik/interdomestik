import { render, screen, within } from '@testing-library/react';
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
      copy.services.title,
      copy.membership.title,
      copy.free.title,
      copy.steps.title,
      copy.trust.title,
      copy.questions.title,
    ]);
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

  it.each(CASES)('says at the first step that flights open no case: $locale $salesOpen', args => {
    const { copy } = renderStory(args.locale, args.salesOpen);
    const [first, ...others] = within(screen.getByTestId('home-steps')).getAllByRole('listitem');
    const limit = copy.steps.before.flights;
    expect(first).toHaveTextContent(limit);
    for (const step of others) expect(step).not.toHaveTextContent(limit);
  });

  it('states the reviewed flight limit word for word', () => {
    expect([sq.hero.story.steps.before.flights, mk.hero.story.steps.before.flights]).toEqual([
      'Për fluturimet e vonuara ose të anuluara ofrojmë vetëm udhëzime falas. Aktualisht nuk hapim raste për to.',
      'За одложени или откажани летови нудиме само бесплатни упатства. Во моментов не отвораме случаи за нив.',
    ]);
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
