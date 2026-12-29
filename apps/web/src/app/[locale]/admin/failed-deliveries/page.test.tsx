import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ setRequestLocale: vi.fn() }));
vi.mock('next-intl/server', () => ({ setRequestLocale: hoisted.setRequestLocale }));
vi.mock('@/features/admin/failed-deliveries/components/FailedDeliveriesPage', () => ({
  FailedDeliveriesPage: () => null,
}));

import AdminFailedDeliveriesRoute from './page';

describe('AdminFailedDeliveriesRoute', () => {
  it('awaits the locale and forwards only the view and cursor fields from search parameters', async () => {
    const createdAt = '2026-12-01T08:00:00.123456Z';
    const view = await AdminFailedDeliveriesRoute({
      params: Promise.resolve({ locale: 'mk' }),
      searchParams: Promise.resolve({
        status: 'unconfirmed',
        beforeRank: '3',
        beforeStatus: 'unconfirmed',
        beforeCreatedAt: createdAt,
        beforeId: 'delivery-1',
        tenantId: 'foreign',
        role: 'admin',
        limit: '999',
      }),
    });

    expect(hoisted.setRequestLocale).toHaveBeenCalledWith('mk');
    expect(view.props).toEqual({
      locale: 'mk',
      cursorInput: {
        status: 'unconfirmed',
        createdAt,
        id: 'delivery-1',
        rank: '3',
        cursorStatus: 'unconfirmed',
      },
    });
  });

  it('keeps repeated cursor fields visible to the server-side validator', async () => {
    const view = await AdminFailedDeliveriesRoute({
      params: Promise.resolve({ locale: 'sq' }),
      searchParams: Promise.resolve({ beforeId: ['delivery-1', 'delivery-2'] }),
    });

    expect(view.props).toEqual({
      locale: 'sq',
      cursorInput: {
        status: undefined,
        createdAt: undefined,
        id: ['delivery-1', 'delivery-2'],
        rank: undefined,
        cursorStatus: undefined,
      },
    });
  });
});
