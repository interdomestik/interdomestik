import mk from '@/messages/mk/hero.json';
import sq from '@/messages/sq/hero.json';
import { createUseTranslationsMock } from '@/test/next-intl-mock';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicContactsProvider, PublicStepLink, type PublicStepName } from './public-step';

const active = vi.hoisted(() => ({ locale: 'sq' as 'sq' | 'mk' }));

vi.mock('next-intl', () => ({
  useTranslations: createUseTranslationsMock(() => (active.locale === 'mk' ? mk : sq)),
}));

const OFFICE = {
  whatsappDisplay: '+389 70 337 140',
  whatsappHref: 'https://wa.me/38970337140',
} as const;

function renderStep(step: PublicStepName) {
  render(
    <PublicContactsProvider value={OFFICE}>
      <PublicStepLink step={step}>open</PublicStepLink>
    </PublicContactsProvider>
  );
  return screen.getByRole('link', { name: 'open' });
}

describe('PublicStepLink', () => {
  beforeEach(() => {
    active.locale = 'sq';
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stays a plain link to the contact card where no office is known', () => {
    render(<PublicStepLink step="offer">open</PublicStepLink>);
    const link = screen.getByRole('link', { name: 'open' });
    expect(link).toHaveAttribute('href', '#contact-us');
    expect(link).not.toHaveAttribute('aria-haspopup');
    fireEvent.click(link);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each(['sq', 'mk'] as const)(
    'says in %s what the free look needs and that nothing can be sent from the page',
    locale => {
      active.locale = locale;
      const copy = (locale === 'mk' ? mk : sq).hero.publicEntry.step.offer;
      fireEvent.click(renderStep('offer'));

      const dialog = screen.getByRole('dialog', { name: copy.title });
      for (const need of Object.values(copy.need)) expect(dialog).toHaveTextContent(need);
      expect(within(dialog).getByTestId('public-step-not-open')).toHaveTextContent(copy.notOpen);
      expect(within(dialog).getByTestId('public-step-whatsapp')).toHaveAttribute(
        'href',
        `https://wa.me/38970337140?text=${encodeURIComponent(copy.message)}`
      );
      // Nothing is collected: no file, no consent box, no send button.
      expect(dialog.querySelector('input, textarea, form')).toBeNull();
    }
  );

  it.each(['legal', 'member'] as const)('prepares the %s question for the office', step => {
    const copy = sq.hero.publicEntry.step[step];
    fireEvent.click(renderStep(step));

    const dialog = screen.getByRole('dialog', { name: copy.title });
    expect(within(dialog).getByTestId('public-step-message')).toHaveTextContent(copy.message);
    expect(within(dialog).queryByTestId('public-step-not-open')).toBeNull();
    expect(dialog).toHaveTextContent(sq.hero.publicEntry.step.noMedical);
  });

  it.each([{ copied: true }, { copied: false }])(
    'says what happened to the message when copied is $copied',
    async ({ copied }) => {
      const writeText = vi.fn(() =>
        copied ? Promise.resolve() : Promise.reject(new Error('clipboard refused'))
      );
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      const step = sq.hero.publicEntry.step;
      fireEvent.click(renderStep('member'));

      fireEvent.click(screen.getByRole('button', { name: step.copy }));
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent(copied ? step.copied : step.copyFailed)
      );
      expect(writeText).toHaveBeenCalledExactlyOnceWith(step.member.message);
    }
  );

  it('closes and returns the focus to its link', async () => {
    const link = renderStep('legal');
    expect(link).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(link);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getAllByRole('button', { name: sq.hero.publicEntry.step.close })[0]
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(link).toHaveFocus());
  });
});
