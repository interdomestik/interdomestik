import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { NotificationItem } from './notification-item';

vi.mock('@/i18n/routing', () => ({ Link: 'a', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', async () => {
  const { createNotificationTranslationsMock } = await import('./notification-ui.test-support');
  return createNotificationTranslationsMock();
});
vi.mock('@interdomestik/ui', async () => {
  const { createNotificationUiMock } = await import('./notification-ui.test-support');
  return createNotificationUiMock({ withOpenControl: true });
});

const base = {
  id: 'n1',
  userId: 'user-123',
  type: 'new_message',
  title: 'New message',
  content: 'You have a new message',
  isRead: true,
  createdAt: '2026-09-12T00:00:00.000Z',
};

function renderItem(notification: { actionUrl: string | null; type?: string; isRead?: boolean }) {
  render(
    <NotificationItem
      notification={{ ...base, ...notification }}
      pending={false}
      blocked={false}
      onMarkAsRead={vi.fn(() => Promise.resolve(true))}
      onClose={vi.fn()}
      markReadLabel="Mark as read"
      viewLabel="View"
    />
  );
  return screen.queryByTestId('notification-action');
}

// 1a n19: a notification opens its allowed destination through the rendered link itself.
describe('NotificationItem destination link', () => {
  it('renders the action href for read and unread notifications', () => {
    expect(renderItem({ actionUrl: '/member/messages' })).toHaveAttribute(
      'href',
      '/member/messages'
    );
  });

  it('renders the unread action href too (navigation waits for the acknowledgement)', () => {
    expect(renderItem({ actionUrl: '/member/messages', isRead: false })).toHaveAttribute(
      'href',
      '/member/messages'
    );
  });

  it('renders a legacy claim notification as the locale-free member claim link', () => {
    expect(
      renderItem({ actionUrl: '/sq/dashboard/claims/claim-1', type: 'claim_submitted' })
    ).toHaveAttribute('href', '/member/claims/claim-1');
  });

  it('renders no link without a destination', () => {
    expect(renderItem({ actionUrl: null })).toBeNull();
  });
});
