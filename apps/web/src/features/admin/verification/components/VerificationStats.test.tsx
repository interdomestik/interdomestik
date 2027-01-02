import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { VerificationStats } from './VerificationStats';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'sq',
}));

const shown = () => screen.getByTestId('verification-total').textContent?.replaceAll('\u00a0', ' ');

it('adds the amounts of each currency on their own', () => {
  render(
    <VerificationStats
      requests={[
        { amount: 12_000, currency: 'EUR' },
        { amount: 615_000, currency: 'MKD' },
        { amount: 50, currency: 'EUR' },
      ]}
    />
  );
  expect(screen.getByText('3')).toBeVisible();
  expect(shown()).toBe('120,50 €6.150,00 MKD');
});

it('names no currency without a request', () => {
  render(<VerificationStats requests={[]} />);
  expect(shown()).toBe('0');
});
