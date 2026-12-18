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
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next/navigation', () => ({ notFound: hoisted.notFound }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    className,
    'data-testid': testId,
  }: {
    children: unknown;
    href: string;
    className?: string;
    'data-testid'?: string;
  }) => (
    <a href={href} data-testid={testId} data-class={className}>
      {children as string}
    </a>
  ),
}));
vi.mock('@/components/admin/admin-page-header', () => ({ AdminPageHeader: () => null }));
vi.mock('@/actions/notification-deliveries', () => ({
  listFailedNotificationDeliveries: hoisted.list,
}));
vi.mock('./RedriveResults', () => ({
  RedriveResults: ({ children }: { children: unknown }) => <div>{children as string}</div>,
}));
vi.mock('./RedriveDeliveryButton', () => ({
  RedriveDeliveryButton: ({ id }: { id: string }) => <button data-redrive={id}>redrive</button>,
}));

import { FailedDeliveriesPage } from './FailedDeliveriesPage';

const laterPage = { createdAt: '2026-12-01T08:00:00.000Z', id: 'delivery-50' };
const render = async (cursorInput?: { createdAt?: string; id?: string }) =>
  renderToStaticMarkup(await FailedDeliveriesPage({ locale: 'en', cursorInput }));

const row = {
  id: 'delivery-51',
  kind: 'claim_status_changed',
  channel: 'email',
  claimId: 'claim-9',
  attempts: 5,
  createdAt: '2026-11-30T08:00:00.000Z',
  terminalAt: null,
};

describe('FailedDeliveriesPage pagination continuity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getSession.mockResolvedValue({ user: { role: 'tenant_admin' } });
  });

  it('offers no first-page link on the first page', async () => {
    hoisted.list.mockResolvedValue({ success: true, data: { items: [row], cursor: laterPage } });

    const html = await render();

    expect(html).toContain('data-testid="failed-deliveries-next"');
    expect(html).not.toContain('failed-deliveries-first-page');
  });

  it('links a later page back to the first page without carrying the cursor', async () => {
    hoisted.list.mockResolvedValue({ success: true, data: { items: [row], cursor: null } });

    const html = await render(laterPage);

    expect(hoisted.list).toHaveBeenCalledWith({ limit: 50, cursor: laterPage });
    expect(html).toMatch(
      /<a href="\/admin\/failed-deliveries" data-testid="failed-deliveries-first-page" data-class="[^"]*\bmin-h-11\b[^"]*">first_page<\/a>/
    );
    expect(html).not.toContain('failed-deliveries-next');
  });

  it('reads an empty later page as the end of the list, not as nothing failed', async () => {
    hoisted.list.mockResolvedValue({ success: true, data: { items: [], cursor: null } });

    const laterHtml = await render(laterPage);
    expect(laterHtml).toContain('end_of_list');
    expect(laterHtml).not.toContain('>empty<');
    expect(laterHtml).toContain('failed-deliveries-first-page');

    const firstHtml = await render();
    expect(firstHtml).toContain('>empty<');
    expect(firstHtml).not.toContain('end_of_list');
    expect(firstHtml).not.toContain('failed-deliveries-first-page');
  });

  it('keeps the retry path, not the first-page link, for a malformed cursor', async () => {
    const html = await render({ createdAt: laterPage.createdAt });

    expect(hoisted.list).not.toHaveBeenCalled();
    expect(html).toContain('failed-deliveries-retry');
    expect(html).not.toContain('failed-deliveries-first-page');
  });

  it('offers only the retry when the action refuses a well-formed but invalid cursor', async () => {
    hoisted.list.mockResolvedValue({ success: false, error: 'invalid_input' });

    const html = await render({ createdAt: 'not-a-timestamp', id: 'delivery-1' });

    expect(hoisted.list).toHaveBeenCalledWith({
      limit: 50,
      cursor: { createdAt: 'not-a-timestamp', id: 'delivery-1' },
    });
    expect(html.match(/href="\/admin\/failed-deliveries"/g)).toHaveLength(1);
    expect(html).toContain('failed-deliveries-retry');
    expect(html).not.toContain('failed-deliveries-first-page');
    expect(html).not.toContain('end_of_list');
  });
});
