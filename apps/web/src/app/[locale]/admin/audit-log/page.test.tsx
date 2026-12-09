import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ setRequestLocale: vi.fn() }));
vi.mock('next-intl/server', () => ({ setRequestLocale: hoisted.setRequestLocale }));
vi.mock('@/features/admin/audit-log/components/AuditLogPage', () => ({ AuditLogPage: () => null }));

import AdminAuditLogRoute from './page';

describe('AdminAuditLogRoute', () => {
  it('forwards only filter and cursor fields', async () => {
    const view = await AdminAuditLogRoute({
      params: Promise.resolve({ locale: 'mk' }),
      searchParams: Promise.resolve({
        action: 'a',
        tenantId: 'foreign',
        limit: '999',
        beforeId: 'i',
      }),
    });
    expect(hoisted.setRequestLocale).toHaveBeenCalledWith('mk');
    expect(view.props).toEqual({
      locale: 'mk',
      search: {
        action: 'a',
        from: undefined,
        to: undefined,
        beforeCreatedAt: undefined,
        beforeId: 'i',
      },
    });
  });
});
