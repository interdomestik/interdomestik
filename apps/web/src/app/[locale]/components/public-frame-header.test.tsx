import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getMessages } from 'next-intl/server';
import type { ComponentProps, ReactElement } from 'react';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublicFrame } from './public-frame';

const mocks = vi.hoisted(() => ({ saveLocale: vi.fn() }));

// The real header and the real provider: only what the frame hands over can be shown.
vi.unmock('next-intl');
vi.mock('next-intl/server', () => ({
  getMessages: async ({ locale }: { locale: string }) => ({
    ...(await import(`@/messages/${locale}/common.json`)).default,
    ...(await import(`@/messages/${locale}/nav.json`)).default,
  }),
}));
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ locale, ...props }: ComponentProps<'a'> & { locale?: string }) => (
    <a data-locale={locale} {...props} />
  ),
}));
vi.mock('@/lib/auth-client', () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: 'user-1', role: 'member' } }, isPending: false }),
  },
}));
vi.mock('@/actions/preferred-locale', () => ({ updatePreferredLocale: mocks.saveLocale }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());

it.each(
  ['sq', 'mk', 'en', 'de', 'sr'].flatMap(locale => [
    { locale, code: 'conflict', text: 'localeSaveError' as const },
    { locale, code: 'profile_scope_unavailable', text: 'localeSwitchUnsaved' as const },
  ])
)('says in $locale that the language was not saved ($code)', async ({ locale, code, text }) => {
  mocks.saveLocale.mockResolvedValueOnce({ success: false, code });
  const frame = (await PublicFrame({ children: null, locale })) as ReactElement<{
    children: ReactElement[];
  }>;
  render(frame.props.children[0]);
  fireEvent.click(screen.getByTestId('public-locale-trigger'));
  fireEvent.click(screen.getByRole('link', { name: locale === 'mk' ? 'sq' : 'mk' }));

  const { common } = await getMessages({ locale });
  expect(common[text]).toEqual(expect.stringMatching(/\s/));
  await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(common[text]));
});
