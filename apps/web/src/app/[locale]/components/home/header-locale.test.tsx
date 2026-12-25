import deCommonMessages from '@/messages/de/common.json';
import deNavMessages from '@/messages/de/nav.json';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { Header } from './header';

const mocks = vi.hoisted(() => ({ push: vi.fn(), saveLocale: vi.fn(), syncLocaleCookie: vi.fn() }));

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: mocks.push }),
  Link: ({ locale, onClick, ...props }: ComponentProps<'a'> & { locale?: string }) => (
    <a
      {...props}
      onClick={event => {
        // next-intl's localized Link synchronizes the cookie before invoking onClick.
        if (locale) mocks.syncLocaleCookie(locale);
        onClick?.(event);
      }}
    />
  ),
}));

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: 'user-1', role: 'member' } }, isPending: false }),
  },
}));

vi.mock('@/actions/preferred-locale', () => ({ updatePreferredLocale: mocks.saveLocale }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

function chooseMacedonian(header = <Header />) {
  render(
    <NextIntlClientProvider
      locale="de"
      messages={{ ...deCommonMessages, ...deNavMessages }}
      timeZone="UTC"
    >
      {header}
    </NextIntlClientProvider>
  );
  const trigger = screen.getByTestId('public-locale-trigger');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('link', { name: 'mk' }));
  return trigger;
}

beforeEach(() => vi.clearAllMocks());

it('saves a signed-in visitor’s chosen locale before navigating', async () => {
  let complete!: (value: { success: true }) => void;
  const result = new Promise<{ success: true }>(resolve => {
    complete = resolve;
  });
  mocks.saveLocale.mockReturnValueOnce(result);

  chooseMacedonian();

  expect(mocks.saveLocale).toHaveBeenCalledExactlyOnceWith({ locale: 'mk' });
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.syncLocaleCookie).not.toHaveBeenCalled();
  complete({ success: true });
  await waitFor(() => expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/', { locale: 'mk' }));
});

it('shows a localized error and stays on the current locale when saving fails', async () => {
  mocks.saveLocale.mockResolvedValueOnce({ success: false, error: 'conflict' });

  const trigger = chooseMacedonian();

  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(deCommonMessages.common.localeSaveError)
  );
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.syncLocaleCookie).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
});

it('keeps the page of the reader outside the home', async () => {
  globalThis.history.replaceState(null, '', '/de/legal/privacy');
  try {
    mocks.saveLocale.mockResolvedValueOnce({ success: true });
    chooseMacedonian(<Header keepsPage />);
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/legal/privacy', { locale: 'mk' })
    );
  } finally {
    globalThis.history.replaceState(null, '', '/');
  }
});

const TOKEN = 'token=secret&next=%2Fsq%2Fmember&tenantId=tenant_mk';

it.each([
  [
    'the booking hint, also a repeated one',
    '/business-membership',
    `default_booking_tenant_id=tenant_mk&default_booking_tenant_id=tenant_ks&${TOKEN}`,
    '?default_booking_tenant_id=tenant_mk&default_booking_tenant_id=tenant_ks',
  ],
  [
    'the campaign of a lead',
    '/business-membership',
    `utm_source=a&utm_medium=b&utm_campaign=c&utm_content=d&utm_term=e&plan=family&${TOKEN}`,
    '?utm_source=a&utm_medium=b&utm_campaign=c&utm_content=d&utm_term=e',
  ],
  ['the chosen plan', '/pricing', `plan=family&${TOKEN}`, '?plan=family'],
  ['the way in to the prices', '/pricing', 'entry=register', '?entry=register'],
  ['nothing private', '/legal/privacy', `default_booking_tenant_id=tenant_mk&${TOKEN}`, ''],
])('keeps %s on %s', async (_what, page, search, kept) => {
  globalThis.history.replaceState(null, '', `/de${page}?${search}`);
  try {
    mocks.saveLocale.mockResolvedValueOnce({ success: true });
    chooseMacedonian(<Header keepsPage />);
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledExactlyOnceWith(`${page}${kept}`, { locale: 'mk' })
    );
    // A visitor without a session follows the link itself.
    fireEvent.click(screen.getByTestId('public-locale-trigger'));
    for (const option of screen.getAllByTestId('public-locale-option')) {
      expect(option).toHaveAttribute('href', `${page}${kept}`);
    }
  } finally {
    globalThis.history.replaceState(null, '', '/');
  }
});
