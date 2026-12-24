import type { ReactNode } from 'react';
import sqHeroMessages from '@/messages/sq/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PublicEntryActions } from './public-entry-actions';
import { takePendingPublicEntryIntent } from './public-entry-intent';

vi.mock('next-intl', () => ({
  useTranslations: createUseTranslationsMock(() => ({ hero: sqHeroMessages.hero })),
}));

vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe('PublicEntryActions', () => {
  it('makes all four immediate-help situations real and keeps flight orientation honest', () => {
    render(<PublicEntryActions publicIntakeOpen />);

    const situations = screen.getByTestId('public-entry-situations');
    const links = within(situations).getAllByRole('link');
    expect(links).toHaveLength(4);
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '#free-start-intake',
      '#free-start-intake',
      '#free-start-intake',
      '#flight-guidance',
    ]);
    expect(links.map(link => link.textContent)).toEqual([
      expect.stringMatching(/Aksident me veturë/),
      expect.stringMatching(/Jam lënduar/i),
      expect.stringMatching(/Dëm në pronë/),
      expect.stringMatching(/Problem me fluturimin/),
    ]);

    const flight = screen.getByTestId('public-entry-flight');
    expect(flight).toHaveTextContent(/Problem me fluturimin/);
    expect(flight).not.toHaveTextContent(/Së shpejti/i);
    expect(flight).toHaveAttribute('href', '#flight-guidance');
  });

  it('reassures a person who has just had an accident beside the four choices', () => {
    render(<PublicEntryActions publicIntakeOpen />);

    expect(screen.getByTestId('public-entry-reassurance')).toHaveTextContent(
      'Siguria vjen e para.'
    );
    // The link is named by the situation alone.
    expect(screen.getByRole('link', { name: 'Aksident me veturë' })).toBe(
      screen.getByTestId('public-entry-vehicle')
    );
  });

  it('leads to no price page and puts the emergency advice with the choices', () => {
    render(<PublicEntryActions publicIntakeOpen />);

    const after = screen.getByRole('region', { name: 'Pas aksidentit' });
    expect(within(after).getByTestId('public-entry-situations')).toBeInTheDocument();
    expect(within(after).getByTestId('public-entry-emergency')).toHaveTextContent(
      /shërbimet lokale të emergjencës/i
    );
    expect(after).toHaveTextContent('Ju vendosni kur dërgohen të dhënat.');
    expect(screen.queryByTestId('public-entry-membership')).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="/pricing"]')).toBeNull();
    expect(document.body).not.toHaveTextContent(/24\/7|garant/i);
  });

  it('hands off all four situations as one-shot local intents', () => {
    const received: unknown[] = [];
    const listener = (event: Event) => received.push((event as CustomEvent).detail);
    window.addEventListener('interdomestik:public-intent', listener);

    render(<PublicEntryActions publicIntakeOpen />);
    fireEvent.click(screen.getByTestId('public-entry-vehicle'));
    fireEvent.click(screen.getByTestId('public-entry-injury'));
    fireEvent.click(screen.getByTestId('public-entry-property'));
    fireEvent.click(screen.getByTestId('public-entry-flight'));

    expect(received).toEqual([
      { intent: 'vehicle' },
      { intent: 'injury' },
      { intent: 'property' },
      { intent: 'flight' },
    ]);
    takePendingPublicEntryIntent();
    window.removeEventListener('interdomestik:public-intent', listener);
  });

  it.each([true, false])(
    'states the flight limit beside the flight choice while the intake is open: %s',
    publicIntakeOpen => {
      render(<PublicEntryActions publicIntakeOpen={publicIntakeOpen} />);

      const after = screen.getByRole('region', { name: 'Pas aksidentit' });
      expect(within(after).getByTestId('home-flight-limit')).toHaveTextContent(
        sqHeroMessages.hero.publicEntry.after.flights
      );
      expect(screen.getAllByTestId('home-flight-limit')).toHaveLength(1);
    }
  );
});
