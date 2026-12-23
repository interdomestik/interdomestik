import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import common from '@/messages/en/common.json';
import settings from '@/messages/en/settings.json';
import commonSq from '@/messages/sq/common.json';
import settingsSq from '@/messages/sq/settings.json';

const hoisted = vi.hoisted(() => ({ read: vi.fn(), toastError: vi.fn() }));

// The shared setup replaces next-intl with a translator that never changes; this test needs the real one.
vi.unmock('next-intl');
vi.mock('@/actions/user-settings', () => ({
  getNotificationPreferences: hoisted.read,
  updateNotificationPreferences: vi.fn(),
}));
vi.mock('@/lib/pwa/push-subscription', () => ({ syncPushSubscription: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: hoisted.toastError, success: vi.fn() } }));

import { NotificationSettings } from './notification-settings';

const STORED = {
  emailClaimUpdates: true,
  emailMarketing: false,
  emailNewsletter: false,
  pushClaimUpdates: false,
  pushMessages: true,
  inAppAll: true,
};

/** Every route refresh delivers the same messages as a new object, so the real translator changes. */
function routeRender(locale: 'en' | 'sq' = 'en') {
  const messages = locale === 'sq' ? { ...commonSq, ...settingsSq } : { ...common, ...settings };
  return (
    <NextIntlClientProvider locale={locale} messages={structuredClone(messages)}>
      <NotificationSettings />
    </NextIntlClientProvider>
  );
}

describe('NotificationSettings across route refreshes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads once, however often the route is refreshed', async () => {
    hoisted.read.mockResolvedValue({ success: true, preferences: STORED });
    const { rerender } = render(routeRender());
    await screen.findAllByRole('checkbox');

    rerender(routeRender());
    rerender(routeRender());

    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(6));
    expect(hoisted.read).toHaveBeenCalledTimes(1);
  });

  it('keeps a read that a refresh overtakes, and reports its failure once', async () => {
    let fail: (result: { success: false; error: string }) => void = () => {};
    hoisted.read.mockReturnValue(new Promise(resolve => (fail = resolve)));
    const { rerender } = render(routeRender());

    rerender(routeRender());
    fail({ success: false, error: 'Failed to fetch preferences' });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      settings.settings.notifications.loadError
    );
    expect(hoisted.read).toHaveBeenCalledTimes(1);
    expect(hoisted.toastError).toHaveBeenCalledTimes(1);
  });

  it('shows the error in the new language, and still reads again on retry', async () => {
    hoisted.read.mockResolvedValueOnce({ success: false, error: 'Failed to fetch preferences' });
    const { rerender } = render(routeRender());
    await screen.findByRole('alert');

    rerender(routeRender('sq'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      settingsSq.settings.notifications.loadError
    );
    expect(hoisted.read).toHaveBeenCalledTimes(1);

    hoisted.read.mockResolvedValueOnce({ success: true, preferences: STORED });
    fireEvent.click(screen.getByRole('button', { name: commonSq.common.tryAgain }));
    expect(await screen.findAllByRole('checkbox')).toHaveLength(6);
    expect(hoisted.read).toHaveBeenCalledTimes(2);
  });
});
