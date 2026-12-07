import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  list: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('notFound');
  }),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: hoisted.getSession } } }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({ notFound: hoisted.notFound }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: unknown; href: string }) => (
    <a href={href}>{children as string}</a>
  ),
}));
vi.mock('@/components/admin/admin-page-header', () => ({ AdminPageHeader: () => null }));
vi.mock('@/actions/notification-deliveries', () => ({
  listFailedNotificationDeliveries: hoisted.list,
}));
vi.mock('./RedriveResults', () => ({
  RedriveResults: ({ children }: { children: unknown }) => (
    <div data-testid="results-boundary">{children as string}</div>
  ),
}));
vi.mock('./RedriveDeliveryButton', () => ({
  RedriveDeliveryButton: ({ id }: { id: string }) => <button data-redrive={id}>redrive</button>,
}));

import { FailedDeliveriesPage } from './FailedDeliveriesPage';

const render = async () => renderToStaticMarkup(await FailedDeliveriesPage({ locale: 'en' }));

const row = {
  id: 'delivery-1',
  kind: 'claim_status_changed',
  channel: 'email',
  claimId: 'claim-9',
  attempts: 5,
  createdAt: '2026-12-01T08:00:00.000000Z',
  terminalAt: '2026-12-01T10:30:00.000Z',
  transport: 'smtp',
  lastErrorCode: 'smtp_550',
  lastErrorDetail: 'mailbox secret@example.com full',
};

describe('FailedDeliveriesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getSession.mockResolvedValue({ user: { role: 'tenant_admin' } });
  });

  it('asks for one page and renders a row per failed delivery without error details', async () => {
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [row, { ...row, id: 'delivery-2', channel: 'push', attempts: 2 }],
        cursor: null,
      },
    });

    const html = await render();

    expect(hoisted.list).toHaveBeenCalledWith({ limit: 50 });
    expect(html.match(/data-testid="failed-delivery-row"/g)).toHaveLength(2);
    expect(html).toContain('claim-9');
    expect(html).toContain('kinds.claim_status_changed');
    expect(html).toContain('channels.email');
    expect(html).toContain('channels.push');
    expect(html).toContain('12/01/2026 11:30');
    expect(html).toContain('data-redrive="delivery-1"');
    expect(html).toContain('data-redrive="delivery-2"');
    expect(html).not.toContain('secret@example.com');
    expect(html).not.toContain('smtp_550');
  });

  it('shows the empty state for a loaded list with no failures', async () => {
    hoisted.list.mockResolvedValue({ success: true, data: { items: [], cursor: null } });

    const html = await render();

    expect(html).toContain('failed-deliveries-empty');
    expect(html).not.toContain('failed-deliveries-error');
  });

  it('reports a failed read with a localized alert and a retry, never an empty list', async () => {
    hoisted.list.mockResolvedValue({ success: false, error: 'boom', code: 'INTERNAL' });

    const html = await render();

    expect(html).toContain('role="alert"');
    expect(html).toContain('load_error');
    expect(html).toContain('href="/admin/failed-deliveries"');
    expect(html).not.toContain('failed-deliveries-empty');
  });

  it.each(['member', 'staff', 'agent', 'branch_manager'])(
    'returns nothing for %s and never reads deliveries',
    async role => {
      hoisted.getSession.mockResolvedValue({ user: { role } });
      await expect(render()).rejects.toThrow('notFound');
      expect(hoisted.list).not.toHaveBeenCalled();
    }
  );

  it('returns nothing without a session', async () => {
    hoisted.getSession.mockResolvedValue(null);
    await expect(render()).rejects.toThrow('notFound');
    expect(hoisted.list).not.toHaveBeenCalled();
  });
});
