import { render as renderDom, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { hoisted } from './failed-deliveries-page.test-mocks';

vi.mock('next-intl/server', () => ({
  getTranslations: () =>
    Promise.resolve((key: string, values?: Record<string, string | number>) =>
      values
        ? `${key}(${Object.entries(values)
            .map(([name, value]) => `${name}=${value}`)
            .join(',')})`
        : key
    ),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    ...rest
  }: {
    children: unknown;
    href: string;
    className?: string;
    'aria-label'?: string;
    'data-testid'?: string;
  }) => (
    <a
      href={href}
      aria-label={rest['aria-label']}
      data-testid={rest['data-testid']}
      className={rest.className}
    >
      {children as string}
    </a>
  ),
}));
vi.mock('./RedriveResults', () => ({
  RedriveResults: ({ children }: { children: unknown }) => (
    <div data-testid="results-boundary">{children as string}</div>
  ),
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
  rank: 1,
  redrive: true,
  cause: 'provider_refused',
  lastErrorCode: 'smtp_550',
  lastErrorDetail: 'mailbox secret@example.com full',
};

describe('FailedDeliveriesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getSession.mockResolvedValue({ user: { role: 'tenant_admin' } });
  });

  it.each([
    ['failed', 'cash_rejected', 'preparation_failed'],
    ['unconfirmed', 'cash_needs_info', 'acceptance_unknown'],
  ] as const)('shows %s cash rows and their cause without redrive', async (status, kind, cause) => {
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [{ ...row, kind, cause, claimId: null, rank: 2, redrive: false }],
        cursor: null,
      },
    });
    const html = renderToStaticMarkup(
      await FailedDeliveriesPage({ locale: 'en', cursorInput: { status } })
    );
    expect(hoisted.list).toHaveBeenCalledWith({ status, limit: 25 });
    expect(html).toContain(`kinds.${kind}`);
    expect(html).toContain(`causes.${cause}`);
    expect(html).not.toContain('data-redrive=');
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

    expect(hoisted.list).toHaveBeenCalledWith({ status: 'failed', limit: 25 });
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

  it('keeps all delivery facts and the resend action within the phone row marker', async () => {
    hoisted.list.mockResolvedValue({ success: true, data: { items: [row], cursor: null } });

    renderDom(await FailedDeliveriesPage({ locale: 'en' }));

    const card = within(screen.getByTestId('failed-delivery-row'));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(card.getByText('causes.provider_refused')).toBeInTheDocument();
    expect(card.getAllByRole('link')).toHaveLength(1);
    expect(card.getByRole('link')).toHaveAttribute('href', '/admin/claims/claim-9');
    expect(card.getByText('kinds.claim_status_changed')).toBeInTheDocument();
    expect(card.getByText('channels.email')).toBeInTheDocument();
    expect(card.getByText('12/01/2026 11:30')).toBeInTheDocument();
    expect(card.getByText('5')).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'redrive' })).toHaveAttribute('data-redrive', row.id);
  });

  it('links each failed delivery to its own case screen, encoded and labelled', async () => {
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [row, { ...row, id: 'delivery-2', claimId: 'claim/10?x=1' }],
        cursor: null,
      },
    });

    const html = await render();
    const link = (deliveryId: string) => {
      const match = new RegExp(
        `<a href="([^"]*)" aria-label="([^"]*)" data-testid="failed-delivery-claim-${deliveryId}" class="([^"]*)">([^<]*)</a>`
      ).exec(html);
      expect(match, deliveryId).not.toBeNull();
      const [, href = '', label = '', className = '', text = ''] = match ?? [];
      return { href, label, className, text };
    };

    const first = link('delivery-1');
    expect(first.href).toBe('/admin/claims/claim-9');
    // The accessible name carries this row's own case id and keeps the visible text in it.
    expect(first.label).toBe('open_claim(id=claim-9)');
    expect(first.label).toContain(first.text);
    expect(first.text).toBe('claim-9');
    expect(first.className.split(' ')).toEqual(
      expect.arrayContaining(['min-h-11', 'focus-visible:ring-2', 'focus-visible:ring-ring'])
    );

    // A hostile id stays one encoded segment of the case route; the label names it unchanged.
    const second = link('delivery-2');
    expect(second.href).toBe('/admin/claims/claim%2F10%3Fx%3D1');
    expect(second.label).toBe('open_claim(id=claim/10?x=1)');
    expect(second.text).toBe('claim/10?x=1');
    expect(html).not.toContain('href="/admin/claims/claim/10');
    expect(html).not.toContain(
      'open_claim(id=claim-9)" data-testid="failed-delivery-claim-delivery-2"'
    );

    expect(html).toContain('data-redrive="delivery-1"');
    expect(html).toContain('data-redrive="delivery-2"');
    expect(html).not.toContain('secret@example.com');
  });

  it('links a colon id as one encoded segment and renders a dot id as plain text', async () => {
    hoisted.list.mockResolvedValue({
      success: true,
      data: {
        items: [
          { ...row, id: 'd-colon', claimId: 'case:42' },
          { ...row, id: 'd-slash', claimId: 'a/b' },
          { ...row, id: 'd-dots', claimId: '..' },
        ],
        cursor: null,
      },
    });

    const html = await render();

    expect(html).toContain('href="/admin/claims/case%3A42"');
    expect(html).toContain('href="/admin/claims/a%2Fb"');
    expect(html).not.toContain('href="/admin/claims/.."');
    expect(html).not.toContain('href="/admin/claims/%2E');
    expect(html).toMatch(/<span data-testid="failed-delivery-claim-d-dots"[^>]*>\.\.<\/span>/);
  });

  it('shows the empty state for a loaded list with no failures', async () => {
    hoisted.list.mockResolvedValue({ success: true, data: { items: [], cursor: null } });

    const html = await render();

    expect(html).toContain('failed-deliveries-empty');
    expect(html).not.toContain('failed-deliveries-error');
    expect(html).not.toContain('/admin/claims/');
  });

  it('reports a failed read with a localized alert and a retry, never an empty list', async () => {
    hoisted.list.mockResolvedValue({ success: false, error: 'boom', code: 'INTERNAL' });

    const html = await render();

    expect(html).toContain('role="alert"');
    expect(html).toContain('load_error');
    expect(html).toContain('href="/admin/failed-deliveries"');
    expect(html).not.toContain('failed-deliveries-empty');
    expect(html).not.toContain('/admin/claims/');
  });

  it('links to the returned cursor and reads page two with the same bounded action', async () => {
    const cursor = { createdAt: row.createdAt, id: row.id, rank: 1, status: 'failed' };
    hoisted.list.mockResolvedValueOnce({ success: true, data: { items: [row], cursor } });
    hoisted.list.mockResolvedValueOnce({
      success: true,
      data: { items: [{ ...row, id: 'older-delivery' }], cursor: null },
    });

    const first = await render();
    const href = /<a href="([^"]+)"[^>]*data-testid="failed-deliveries-next"/
      .exec(first)?.[1]
      ?.replaceAll('&amp;', '&');
    expect(href).toBeDefined();
    const url = new URL(href ?? '', 'https://example.invalid');
    expect(url.pathname).toBe('/admin/failed-deliveries');
    expect([...url.searchParams]).toEqual([
      ['status', 'failed'],
      ['beforeCreatedAt', cursor.createdAt],
      ['beforeId', cursor.id],
      ['beforeRank', '1'],
      ['beforeStatus', 'failed'],
    ]);

    const second = renderToStaticMarkup(
      await FailedDeliveriesPage({
        locale: 'en',
        cursorInput: {
          createdAt: url.searchParams.get('beforeCreatedAt') ?? undefined,
          id: url.searchParams.get('beforeId') ?? undefined,
          rank: url.searchParams.get('beforeRank') ?? undefined,
          cursorStatus: url.searchParams.get('beforeStatus') ?? undefined,
        },
      })
    );

    expect(hoisted.list).toHaveBeenNthCalledWith(1, { status: 'failed', limit: 25 });
    expect(hoisted.list).toHaveBeenNthCalledWith(2, { status: 'failed', limit: 25, cursor });
    expect(second).toContain('data-redrive="older-delivery"');
    expect(second).not.toContain('beforeCreatedAt=');
  });

  it.each([
    { id: 'delivery-1' },
    { createdAt: row.createdAt, id: ['delivery-1', 'delivery-2'] },
    { createdAt: row.createdAt },
  ])('refuses an invalid cursor before the list action', async cursorInput => {
    const html = renderToStaticMarkup(await FailedDeliveriesPage({ locale: 'en', cursorInput }));

    expect(html).toContain('failed-deliveries-error');
    expect(html).toContain('href="/admin/failed-deliveries"');
    expect(html).not.toContain('failed-deliveries-empty');
    expect(hoisted.list).not.toHaveBeenCalled();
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
