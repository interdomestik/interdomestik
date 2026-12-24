import sqHeroMessages from '@/messages/sq/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicHelpCard } from './public-help-card';

vi.mock('next-intl', () => ({
  useTranslations: createUseTranslationsMock(() => ({ hero: sqHeroMessages.hero })),
}));

const KS_CONTACTS = {
  viberDisplay: '+383 49 900 600',
  whatsappDisplay: '+383 49 900 600',
  whatsappHref: 'https://wa.me/38349900600',
} as const;

describe('PublicHelpCard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers one help card with both confirmed channels and the safety copy', () => {
    render(<PublicHelpCard contacts={KS_CONTACTS} />);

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
    expect(document.body).not.toHaveTextContent(/24\/7|garant/i);
  });

  it('names each number in its own card when the channels differ', () => {
    render(<PublicHelpCard contacts={{ ...KS_CONTACTS, viberDisplay: '+383 49 000 000' }} />);
    expect(screen.queryByTestId('public-help-shared-number')).toBeNull();
    for (const number of ['+383 49 900 600', '+383 49 000 000']) {
      expect(screen.getByText(number)).not.toHaveClass('hidden');
    }
  });

  it('shows no Viber where the office has no confirmed account', () => {
    render(
      <PublicHelpCard
        contacts={{ whatsappDisplay: '+389 70 337 140', whatsappHref: 'https://wa.me/38970337140' }}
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
      render(<PublicHelpCard contacts={KS_CONTACTS} />);

      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      fireEvent.click(screen.getByTestId('public-help-viber'));

      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(status));
      expect(writeText).toHaveBeenCalledExactlyOnceWith('+383 49 900 600');
      expect(screen.getByTestId('public-help-card')).toHaveTextContent('+383 49 900 600');
    }
  );
});
