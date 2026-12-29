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
vi.mock('@/actions/audit-log', () => ({ listAuditLog: hoisted.list }));

import { AuditLogPage } from './AuditLogPage';

const render = async (search?: Parameters<typeof AuditLogPage>[0]['search']) =>
  renderToStaticMarkup(await AuditLogPage({ locale: 'en', search }));

const row = {
  id: 'audit-1',
  createdAt: '2026-12-01T08:00:00.000000Z',
  actorId: 'u1',
  actorName: 'Gazmend',
  actorRole: 'admin',
  action: 'claim.status_changed',
  entityType: 'claim',
  entityId: 'claim-9',
  branchId: 'b1',
  branchName: 'Skopje',
};

describe('AuditLogPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getSession.mockResolvedValue({ user: { role: 'tenant_admin' } });
  });

  it.each(['admin', 'tenant_admin'])('renders the rows for %s', async role => {
    hoisted.getSession.mockResolvedValue({ user: { role } });
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [row, { ...row, id: 'audit-2', branchName: null, actorName: null }],
        cursor: null,
        actions: [row.action],
      },
    });
    const html = await render();
    expect(hoisted.list).toHaveBeenCalledWith({ limit: 50 });
    expect(html.match(/data-testid="audit-log-row"/g)).toHaveLength(2);
    for (const text of [
      'Gazmend',
      'claim.status_changed',
      'claim-9',
      'Skopje',
      'no_branch',
      '12/01/2026 09:00',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('for="audit-log-action"');
    expect(html).toContain('id="audit-log-from"');
    expect(html).toContain('id="audit-log-to"');
  });

  it.each([null, 'super_admin', 'staff', 'branch_manager', 'agent', 'member'])(
    'answers %s with a 404 before any read',
    async role => {
      hoisted.getSession.mockResolvedValue(role ? { user: { role } } : null);
      await expect(render()).rejects.toThrow('notFound');
      expect(hoisted.list).not.toHaveBeenCalled();
    }
  );

  it('shows no content field even if one were present on a row', async () => {
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [{ ...row, metadata: { body: 'secret message' }, content: 'secret note' }],
        cursor: null,
        actions: [],
      },
    });
    const html = await render();
    expect(html).not.toContain('secret');
  });

  it('shows the empty state and a retryable error, never an empty list for a failed read', async () => {
    hoisted.list.mockResolvedValueOnce({
      success: true,
      data: { items: [], cursor: null, actions: [] },
    });
    expect(await render()).toContain('audit-log-empty');
    hoisted.list.mockResolvedValueOnce({ success: false, error: 'x', code: 'INTERNAL' });
    const failed = await render();
    expect(failed).toContain('role="alert"');
    expect(failed).not.toContain('audit-log-empty');
  });

  it('passes filters on and keeps them in the next-page link', async () => {
    const cursor = { createdAt: row.createdAt, id: row.id };
    hoisted.list.mockResolvedValue({ success: true, data: { items: [row], cursor, actions: [] } });
    const html = await render({
      action: 'claim.status_changed',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(hoisted.list).toHaveBeenCalledWith({
      limit: 50,
      action: 'claim.status_changed',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    const href = html.match(/href="(\/admin\/audit-log\?[^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
    const url = new URL(href ?? '', 'https://example.invalid');
    expect([...url.searchParams]).toEqual([
      ['action', 'claim.status_changed'],
      ['from', '2026-12-01'],
      ['to', '2026-12-31'],
      ['beforeCreatedAt', cursor.createdAt],
      ['beforeId', cursor.id],
    ]);
  });

  it('links only the payment attempt and carries the current audit filters and cursor', async () => {
    const search = {
      action: 'cash.payment_recorded',
      from: '2026-12-01',
      to: '2026-12-31',
      beforeCreatedAt: '2026-12-08T08:00:00.000001Z',
      beforeId: 'previous-row',
    };
    const payment = { ...row, action: search.action, entityType: 'payment_attempt' };
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [
          { ...payment, entityId: 'attempt-7' },
          { ...payment, id: 'audit-2', entityType: 'claim', entityId: 'attempt-8' },
          { ...payment, id: 'audit-3', entityId: '..' },
          { ...payment, id: 'audit-4', entityId: 'bad\\id' },
          { ...payment, id: 'audit-5', entityId: null },
        ],
        cursor: { createdAt: row.createdAt, id: 'next-row' },
        actions: [search.action],
      },
    });

    document.body.innerHTML = await render(search);
    const links = document.querySelectorAll<HTMLAnchorElement>('[data-testid="audit-log-row"] a');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe('view_proof');
    expect(links[0]?.pathname).toBe('/admin/leads');
    expect(Object.fromEntries(new URLSearchParams(links[0]?.search))).toEqual({
      selected: 'attempt-7',
      audit: '1',
      ...search,
    });
  });

  it('refuses a half-given cursor before the action', async () => {
    const html = await render({ beforeId: 'x' });
    expect(hoisted.list).not.toHaveBeenCalled();
    expect(html).toContain('audit-log-error');
  });
});
