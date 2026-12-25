import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import de from '@/messages/de/common.json';
import en from '@/messages/en/common.json';
import mk from '@/messages/mk/common.json';
import sq from '@/messages/sq/common.json';
import sr from '@/messages/sr/common.json';
import { OpsQueryState } from './OpsQueryState';

vi.unmock('next-intl');

it('keeps pending, failed and filtered reads distinct and only offers an available retry', async () => {
  const retry = vi.fn();
  const content = (loading: boolean, error: boolean, onRetry?: () => void) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Skopje">
      <OpsQueryState
        appearance="office"
        loading={loading}
        error={error}
        isEmpty
        isFiltered
        onRetry={onRetry}
      >
        Rows
      </OpsQueryState>
    </NextIntlClientProvider>
  );

  const { rerender } = render(content(true, false));
  expect(screen.getByRole('status')).toHaveTextContent(en.common.loading);
  expect(screen.queryByText('Rows')).toBeNull();

  rerender(content(false, true));
  expect(screen.getByRole('alert')).toHaveTextContent(en.common.officeList.readFailed);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();

  rerender(content(false, true, retry));
  await userEvent.setup().click(screen.getByRole('button', { name: en.common.officeList.retry }));
  expect(retry).toHaveBeenCalledOnce();

  rerender(content(false, false));
  expect(screen.getByRole('status')).toHaveTextContent(en.common.officeList.filteredEmpty);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('preserves the existing claims-list empty copy when the list has not opted in', () => {
  render(
    <OpsQueryState isEmpty emptyTitle="No claims found">
      Rows
    </OpsQueryState>
  );
  expect(screen.getByRole('heading', { name: 'No claims found' })).toBeVisible();
});

it.each([sq, mk, en, sr, de])(
  'has all four distinct list labels in each supported catalogue',
  messages => {
    const { empty, filteredEmpty, readFailed, retry } = messages.common.officeList;
    const copy = [empty, filteredEmpty, readFailed, retry, messages.common.loading];
    expect(copy.every(label => label.trim().length > 0)).toBe(true);
    expect(new Set(copy).size).toBe(copy.length);
  }
);
