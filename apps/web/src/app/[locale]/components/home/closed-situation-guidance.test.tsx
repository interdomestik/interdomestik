import type { ReactNode } from 'react';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSupportContacts } from '@/lib/support-contacts';
import { HeroSection } from './hero-section';
import { PublicHelpSection } from './public-help-card';
import { takePendingPublicEntryIntent } from './public-entry-intent';

const LOCALES = ['sq', 'mk', 'en', 'sr', 'de'] as const;
const SITUATIONS = ['vehicle', 'injury', 'property', 'flight'] as const;
type TestLocale = (typeof LOCALES)[number];

const mockState = vi.hoisted(() => ({ locale: 'sq' }));

function readCatalogue(locale: string, name: string) {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), 'src/messages', locale, `${name}.json`), 'utf8')
  );
}

const catalogues = Object.fromEntries(
  LOCALES.map(locale => [
    locale,
    Object.assign(
      {},
      ...[
        'hero',
        'freeStart',
        'accidentJourney',
        'injuryJourney',
        'propertyJourney',
        'flightJourney',
        'pricing',
        'nav',
      ].map(name => readCatalogue(locale, name))
    ),
  ])
);

vi.mock('next-intl', () => ({
  useLocale: () => mockState.locale,
  useTranslations: (namespace?: string) =>
    createUseTranslationsMock(() => catalogues[mockState.locale])(namespace),
}));

vi.mock('@/i18n/routing', () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
  routing: { locales: ['sq', 'en', 'sr', 'mk', 'de'], defaultLocale: 'sq' },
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

/** The safety and boundary sentences each closed situation must repeat word for word. */
function reviewedSentences(locale: TestLocale): Record<(typeof SITUATIONS)[number], string[]> {
  const { accidentJourney, flightJourney, freeStart, injuryJourney, propertyJourney } =
    catalogues[locale];
  return {
    vehicle: [
      ...Object.values<string>(freeStart.urgentAdvice.vehicle),
      accidentJourney.evidence.body,
      ...Object.values<string>(accidentJourney.evidence.items),
    ],
    injury: [
      injuryJourney.urgent.body,
      injuryJourney.urgent.emergency,
      injuryJourney.evidence.body,
      ...Object.values<string>(injuryJourney.evidence.items),
    ],
    property: [
      ...Object.values<string>(freeStart.urgentAdvice.property),
      propertyJourney.evidence.body,
      ...Object.values<string>(propertyJourney.evidence.items),
    ],
    flight: [
      flightJourney.result.boundary,
      flightJourney.priority.emergency,
      flightJourney.priority.expenses,
      ...Object.values<string>(flightJourney.result.evidence),
    ],
  };
}

function renderHome(locale: TestLocale, publicIntakeOpen: boolean) {
  mockState.locale = locale;
  return render(
    <HeroSection locale={locale} primaryHref="/help-now" publicIntakeOpen={publicIntakeOpen} />
  );
}

describe('the four situations while the public intake is closed', () => {
  afterEach(() => {
    takePendingPublicEntryIntent();
  });

  it.each(LOCALES)('%s: each choice leads to its own guidance on the page', locale => {
    renderHome(locale, false);
    const { publicEntry } = catalogues[locale].hero;
    const reviewed = reviewedSentences(locale);
    const targets = new Set<Element>();

    for (const situation of SITUATIONS) {
      const choice = screen.getByTestId(`public-entry-${situation}`);
      const target = document.querySelector<HTMLElement>(choice.getAttribute('href')!);
      expect(target, situation).not.toBeNull();
      targets.add(target!);

      const guidance = within(target!);
      expect(
        guidance.getByRole('heading', { level: 2, name: publicEntry[situation], hidden: true })
      ).toBeInTheDocument();
      for (const sentence of reviewed[situation]) {
        expect(target).toHaveTextContent(sentence);
      }
      expect(target).toHaveTextContent(publicEntry.closedContact);
      // No translation key may reach the page.
      expect(target).not.toHaveTextContent(/Journey\.|freeStart\.|publicEntry\./);
      if (situation !== 'flight') expect(target).toHaveTextContent(publicEntry.closedBody);
    }

    expect(targets.size).toBe(SITUATIONS.length);
  });

  it('follows the plain fragment: no intent, no intercepted click, no router link', () => {
    renderHome('sq', false);
    const received = vi.fn();
    window.addEventListener('interdomestik:public-intent', received);

    for (const situation of SITUATIONS) {
      const choice = screen.getByTestId(`public-entry-${situation}`);
      expect(choice).not.toHaveAttribute('data-client-link');
      // `true` means nothing prevented the browser from following the fragment.
      expect(fireEvent.click(choice)).toBe(true);
    }

    expect(received).not.toHaveBeenCalled();
    expect(takePendingPublicEntryIntent()).toBeNull();
    window.removeEventListener('interdomestik:public-intent', received);
  });

  it('leads each situation to the contact card at the end of the page', () => {
    renderHome('sq', false);
    render(
      <PublicHelpSection contacts={getSupportContacts({ locale: 'sq', tenantId: 'tenant_ks' })} />
    );
    for (const situation of SITUATIONS) {
      const link = screen
        .getByTestId(`closed-situation-${situation}`)
        .querySelector('a[href="#contact-us"]');
      expect(link, situation).toHaveTextContent(catalogues.sq.hero.publicEntry.closedContact);
    }
    expect(
      document.querySelector('#contact-us a[href="https://wa.me/38349900600"]')
    ).not.toBeNull();
  });
});

describe('the four situations while the public intake is open', () => {
  it.each(LOCALES)('%s: each choice keeps the intake or the flight journey', locale => {
    renderHome(locale, true);
    expect(
      SITUATIONS.map(situation =>
        screen.getByTestId(`public-entry-${situation}`).getAttribute('href')
      )
    ).toEqual([
      '#free-start-intake',
      '#free-start-intake',
      '#free-start-intake',
      '#flight-guidance',
    ]);
    for (const situation of SITUATIONS) {
      expect(screen.queryByTestId(`closed-situation-${situation}`)).toBeNull();
    }
    expect(document.body).not.toHaveTextContent(catalogues[locale].hero.publicEntry.closedBody);
  });
});
