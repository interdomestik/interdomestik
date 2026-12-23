import type { ReactNode } from 'react';
import sqHeroMessages from '@/messages/sq/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

const KS_CONTACTS = {
  viberDisplay: '+383 49 900 600',
  whatsappDisplay: '+383 49 900 600',
  whatsappHref: 'https://wa.me/38349900600',
} as const;

describe('PublicEntryActions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes all four immediate-help situations real and keeps flight orientation honest', () => {
    render(<PublicEntryActions contacts={KS_CONTACTS} publicIntakeOpen />);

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
      expect.stringMatching(/aksident me veturë/i),
      expect.stringMatching(/Jam lënduar/i),
      expect.stringMatching(/dëm në pronë/i),
      expect.stringMatching(/Fluturimi im u vonua ose u anulua/i),
    ]);

    const flight = screen.getByTestId('public-entry-flight');
    expect(flight).toHaveTextContent(/Fluturimi im u vonua ose u anulua/i);
    expect(flight).not.toHaveTextContent(/Së shpejti/i);
    expect(flight).toHaveAttribute('href', '#flight-guidance');
  });

  it('offers one help card with both confirmed channels and the safety copy', () => {
    render(<PublicEntryActions contacts={KS_CONTACTS} publicIntakeOpen />);

    const help = screen.getByRole('region', { name: 'Nuk jeni të sigurt? Na shkruani.' });
    expect(screen.getAllByTestId('public-help-card')).toEqual([help]);
    expect(within(help).getByRole('link', { name: 'Hapni WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/38349900600'
    );
    expect(document.querySelectorAll('a[href^="https://wa.me/"]')).toHaveLength(1);
    expect(within(help).getByRole('button', { name: 'Kopjoni numrin' })).toBeInTheDocument();
    // The phone names the shared number once above the cards; wider screens name it in each card.
    expect(screen.getByTestId('public-help-shared-number')).toHaveTextContent(
      'I njëjti numër për të dyja: +383 49 900 600'
    );
    expect(within(help).getAllByText('+383 49 900 600')).toHaveLength(3);
    expect(help.querySelector('a[href^="viber:"]')).toBeNull();
    expect(help).toHaveTextContent(/jashtë vendit/i);
    expect(help).toHaveTextContent('Përgjigjemi gjatë orarit të punës. Mesazhi nuk hap rast.');
    expect(screen.getByText(/shërbimet lokale të emergjencës/i)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/24\/7|garant/i);
  });

  it('names each number in its own card when the channels differ', () => {
    render(
      <PublicEntryActions
        contacts={{ ...KS_CONTACTS, viberDisplay: '+383 49 000 000' }}
        publicIntakeOpen
      />
    );
    expect(screen.queryByTestId('public-help-shared-number')).toBeNull();
    for (const number of ['+383 49 900 600', '+383 49 000 000']) {
      expect(screen.getByText(number)).not.toHaveClass('hidden');
    }
  });

  it('shows no Viber where the office has no confirmed account', () => {
    render(
      <PublicEntryActions
        contacts={{ whatsappDisplay: '+389 70 337 140', whatsappHref: 'https://wa.me/38970337140' }}
        publicIntakeOpen
      />
    );
    expect(screen.getByTestId('public-help-whatsapp')).toHaveAttribute(
      'href',
      'https://wa.me/38970337140'
    );
    expect(screen.queryByTestId('public-help-viber')).toBeNull();
    expect(screen.queryByTestId('public-help-shared-number')).toBeNull();
    expect(document.body).not.toHaveTextContent(/viber/i);
  });

  it.each([
    { copied: true, status: 'Numri u kopjua. Hapni Viber dhe ngjiteni te kërkimi.' },
    { copied: false, status: 'Numri nuk u kopjua. Shkruajeni vetë në Viber.' },
  ])(
    'says what happened to the Viber number when copied is $copied',
    async ({ copied, status }) => {
      const writeText = vi.fn(() =>
        copied ? Promise.resolve() : Promise.reject(new Error('clipboard refused'))
      );
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      render(<PublicEntryActions contacts={KS_CONTACTS} publicIntakeOpen />);

      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      fireEvent.click(screen.getByTestId('public-help-viber'));

      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(status));
      expect(writeText).toHaveBeenCalledExactlyOnceWith('+383 49 900 600');
      expect(screen.getByTestId('public-help-card')).toHaveTextContent('+383 49 900 600');
    }
  );

  it('reassures a person who has just had an accident beside the accident choice', () => {
    render(<PublicEntryActions contacts={KS_CONTACTS} publicIntakeOpen />);

    expect(screen.getByTestId('public-entry-reassurance')).toHaveTextContent(
      'Sapo keni pasur aksident? Siguria vjen e para.'
    );
    // The link is named by the situation alone.
    expect(screen.getByRole('link', { name: 'Kam pasur aksident me veturë' })).toBe(
      screen.getByTestId('public-entry-vehicle')
    );
  });

  it('keeps only the immediate-help and support groups without the retired membership row', () => {
    render(<PublicEntryActions contacts={KS_CONTACTS} publicIntakeOpen />);

    expect(screen.getByTestId('public-entry-situations')).toBeInTheDocument();
    expect(screen.queryByTestId('public-entry-membership')).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="/pricing"]')).toBeNull();
  });

  it('hands off all four situations as one-shot local intents', () => {
    const received: unknown[] = [];
    const listener = (event: Event) => received.push((event as CustomEvent).detail);
    window.addEventListener('interdomestik:public-intent', listener);

    render(<PublicEntryActions contacts={{}} publicIntakeOpen />);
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
});
