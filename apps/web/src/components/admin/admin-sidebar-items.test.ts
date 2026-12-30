import { describe, expect, it } from 'vitest';
import { ROLES } from '@interdomestik/shared-auth';
import { adminSidebarItems } from './admin-sidebar-items';

const NO_ACCESS = { canAccessUsers: false, canReadAnalytics: false };

describe('sponsor admin navigation', () => {
  it('uses a distinct icon for every admitted destination', () => {
    const icons = adminSidebarItems(ROLES.tenant_admin, null, {
      canAccessUsers: true,
      canReadAnalytics: true,
    })
      .filter(item => !item.hidden)
      .map(item => item.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
  it.each([ROLES.admin, ROLES.tenant_admin, ROLES.super_admin, ROLES.branch_manager])(
    'admits %s',
    role => {
      expect(
        adminSidebarItems(role, 'branch-1', NO_ACCESS).some(item => item.href === '/admin/sponsors')
      ).toBe(true);
    }
  );
  it.each([ROLES.auditor, ROLES.global_support, ROLES.member, ROLES.branch_manager])(
    'refuses %s without branch authority',
    role => {
      expect(
        adminSidebarItems(role, null, NO_ACCESS).some(item => item.href === '/admin/sponsors')
      ).toBe(false);
    }
  );
});

describe('admin navigation capabilities', () => {
  it.each(['staff', 'agent'])(
    'shows people and analytics for %s with server-resolved admin capabilities',
    role => {
      const paths = adminSidebarItems(role, null, {
        canAccessUsers: true,
        canReadAnalytics: true,
      }).map(item => item.href);
      expect(paths).toEqual(
        expect.arrayContaining([
          '/admin/users',
          '/admin/users?role=agent',
          '/admin/users?role=admin,staff',
          '/admin/analytics',
        ])
      );
      expect(paths).not.toContain('/admin/settings');
    }
  );

  it('honors a server denial even for a primary admin role', () => {
    const items = adminSidebarItems('admin', null, {
      canAccessUsers: false,
      canReadAnalytics: false,
    });
    expect(items.filter(item => item.peopleKey)).toHaveLength(0);
    expect(items.map(item => item.href)).not.toContain('/admin/analytics');
  });

  it.each([
    ['super_admin', true, true, true],
    ['tenant_admin', true, true, false],
    ['admin', true, true, false],
    ['branch_manager', false, true, false],
  ] as const)('%s only sees admitted links', (role, people, analytics, settings) => {
    const paths = adminSidebarItems(role, 'branch-1', {
      canAccessUsers: people,
      canReadAnalytics: analytics,
    }).map(item => item.href);
    for (const href of [
      '/admin/users',
      '/admin/users?role=agent',
      '/admin/users?role=admin,staff',
    ]) {
      expect(paths.includes(href)).toBe(people);
    }
    expect(paths.includes('/admin/analytics')).toBe(analytics);
    expect(paths.includes('/admin/settings')).toBe(settings);
  });

  it.each([null, '', '   '])('hides analytics from a manager without a branch (%j)', branchId => {
    expect(
      adminSidebarItems('branch_manager', branchId, NO_ACCESS).map(item => item.href)
    ).not.toContain('/admin/analytics');
  });
});

describe('failed deliveries navigation', () => {
  const href = '/admin/failed-deliveries';
  const caps = { canAccessUsers: true, canReadAnalytics: true };
  it.each([ROLES.admin, ROLES.tenant_admin, ROLES.super_admin])('admits %s', role => {
    expect(adminSidebarItems(role, null, caps).some(item => item.href === href)).toBe(true);
  });
  it.each([ROLES.member, ROLES.branch_manager, 'staff', 'agent'])('hides it from %s', role => {
    expect(adminSidebarItems(role, 'branch-1', caps).some(item => item.href === href)).toBe(false);
  });
});

describe('audit log navigation', () => {
  const href = '/admin/audit-log';
  const caps = { canAccessUsers: true, canReadAnalytics: true };
  it.each([ROLES.admin, ROLES.tenant_admin])('admits %s', role => {
    expect(adminSidebarItems(role, null, caps).some(item => item.href === href)).toBe(true);
  });
  it.each([ROLES.super_admin, ROLES.member, ROLES.branch_manager, 'staff', 'agent'])(
    'hides it from %s',
    role => {
      expect(adminSidebarItems(role, 'branch-1', caps).some(item => item.href === href)).toBe(
        false
      );
    }
  );
});

describe('branch dashboard navigation', () => {
  const caps = { canAccessUsers: true, canReadAnalytics: true };
  const dashboards = (role: string, branchId: string | null) =>
    adminSidebarItems(role, branchId, caps).filter(item => item.title === 'branchDashboard');

  it('links a branch manager to their own branch dashboard', () => {
    expect(dashboards(ROLES.branch_manager, 'branch-1').map(item => item.href)).toEqual([
      '/admin/branches/branch-1',
    ]);
  });
  it.each([null, '', '   '])('hides it from a branch manager without a branch (%j)', branchId => {
    expect(dashboards(ROLES.branch_manager, branchId)).toHaveLength(0);
  });
  it.each([ROLES.admin, ROLES.tenant_admin, ROLES.super_admin, 'staff', 'agent'])(
    'does not add it for %s',
    role => {
      expect(dashboards(role, 'branch-1')).toHaveLength(0);
    }
  );
});

describe('member import review navigation', () => {
  const reviews = { ...NO_ACCESS, canReviewMemberImports: true };
  const paths = (role: string, capabilities = NO_ACCESS) =>
    adminSidebarItems(role, 'branch-1', capabilities).map(item => item.href);

  it('links only a tenant_admin, and only where the server says that the screen exists', () => {
    expect(paths(ROLES.tenant_admin, reviews)).toContain('/admin/import/review');
    expect(paths(ROLES.tenant_admin)).not.toContain('/admin/import/review');
    for (const role of [ROLES.admin, ROLES.super_admin, ROLES.branch_manager, ROLES.staff])
      expect(paths(role, reviews)).not.toContain('/admin/import/review');
  });

  it('has its own icon', () => {
    const icons = adminSidebarItems(ROLES.tenant_admin, null, {
      ...reviews,
      canAccessUsers: true,
      canReadAnalytics: true,
    }).map(item => item.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
});
