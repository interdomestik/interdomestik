import { state } from './role-shell.mocks.setup';
import { adminSidebarItems } from '@/components/admin/admin-sidebar-items';
import { localeSwitchHref } from '@/lib/locale-switch-href';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoleShell } from './admin-role-shell';
import type { FrameMenu } from './frame-menu';

const frame = vi.hoisted(() => vi.fn());
vi.mock('./frame-shell', () => ({
  FrameShell: ({ menu }: { menu: FrameMenu }) => {
    frame(menu);
    return null;
  },
}));

const capabilities = { canAccessUsers: true, canReadAnalytics: true };
const cursor = 'beforeCreatedAt=2026-12-08T08%3A00%3A00.000001Z&beforeId=audit-1';
const filters = 'action=PAYMENT_REJECT&from=2026-12-01&to=2026-12-31';

function switchHref(path: string, query: string, role = 'tenant_admin') {
  state.pathname = path;
  state.query = query;
  render(
    <AdminRoleShell
      user={{
        role,
        branchId: 'branch-a',
        name: 'Synthetic Administrator',
        email: 'audit-admin@example.test',
        capabilities,
      }}
      tenantSelector={null}
    >
      content
    </AdminRoleShell>
  );
  const menu: FrameMenu = frame.mock.lastCall?.[0];
  return localeSwitchHref(path, query, menu.retainedLocaleQueryKeys ?? []);
}

beforeEach(() => frame.mockClear());

describe('admin language switch query', () => {
  it('retains the checked filters and exact audit cursor', () => {
    const path = '/admin/audit-log';
    expect(switchHref(path, filters + '&' + cursor + '&tenantId=other&unknown=secret')).toBe(
      path + '?' + filters + '&' + cursor
    );
  });

  it.each([
    ['action=one&action=two&to=2026-12-31', 'to=2026-12-31'],
    ['action=bad%20value&from=wrong&to=2026-12-31', 'to=2026-12-31'],
    ['action=PAYMENT_REJECT&beforeCreatedAt=invalid&beforeId=row', 'action=PAYMENT_REJECT'],
    ['action=PAYMENT_REJECT&beforeId=row', 'action=PAYMENT_REJECT'],
    ['beforeCreatedAt=2026-12-08T08%3A00%3A00Z&beforeId=row&beforeId=next', ''],
  ])('drops malformed audit fields and cursor pairs in %s', (query, retained) => {
    const path = '/admin/audit-log';
    expect(switchHref(path, query)).toBe(retained ? path + '?' + retained : path);
  });

  it('retains the selected payment and its checked audit return context', () => {
    const path = '/admin/leads';
    const query = filters + '&' + cursor + '&audit=1&selected=attempt-7';
    expect(switchHref(path, query + '&state=resolved&query=secret')).toBe(path + '?' + query);
  });

  it('retains the audit return after the payment drawer closes', () => {
    const path = '/admin/leads';
    const query = filters + '&' + cursor + '&audit=1';
    expect(switchHref(path, query)).toBe(path + '?' + query);
  });

  it.each([
    'audit=1&selected=..',
    'audit=1&audit=1&selected=attempt-7',
    'audit=1&selected=attempt-7&view=duplicates',
  ])('drops an invalid payment context in %s', query => {
    const path = '/admin/leads';
    expect(switchHref(path, query + '&' + filters + '&tenantId=one')).toBe(path + '?tenantId=one');
  });

  const otherRoutes = ['super_admin', 'tenant_admin', 'admin', 'branch_manager'].flatMap(role => {
    const routes = adminSidebarItems(role, 'branch-a', capabilities).map(
      item => item.href.split('?')[0]!
    );
    return [...new Set(routes)]
      .filter(path => path !== '/admin/audit-log')
      .map(path => ({ role, path }));
  });

  it.each(otherRoutes)('keeps the existing policy for $role at $path', ({ role, path }) => {
    const retained = role === 'branch_manager' ? 'tenantId=one&fromBranch=1' : 'tenantId=one';
    expect(switchHref(path, filters + '&tenantId=one&fromBranch=1&selected=attempt-7', role)).toBe(
      path + '?' + retained
    );
  });
});
