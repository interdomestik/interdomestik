import { beforeEach, vi } from 'vitest';
import { translationFns } from './admin-user-roles-panel.test-support';

const navigationMocks = vi.hoisted(() => ({
  refresh: vi.fn(),
}));

const rbacMocks = vi.hoisted(() => ({
  listBranches: vi.fn((_params?: unknown) => Promise.resolve({ success: true as const, data: [] })),
  listUserRoles: vi.fn((_params?: unknown) =>
    Promise.resolve({
      success: true as const,
      data: [] as Array<{ id: string; role: string; branchId: string | null }>,
    })
  ),
  grantUserRole: vi.fn(() => Promise.resolve({ success: true })),
  revokeUserRole: vi.fn(() => Promise.resolve({ success: true })),
  createBranch: vi.fn(() => Promise.resolve({ success: true })),
}));

vi.mock('@/actions/admin-rbac', () => rbacMocks);

const navigationState = vi.hoisted(() => ({
  tenantId: 'tenant_xk' as string | null,
  locale: 'en',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: navigationMocks.refresh,
  }),
  useParams: () => ({ locale: navigationState.locale }),
}));

vi.mock('@/lib/roles-i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/roles-i18n')>()),
  getRoleLabel: vi.fn((_tCommon: unknown, role: string) => `role:${role}`),
}));

vi.mock('next-intl', () => ({
  useTranslations: (namespace?: string) => {
    if (namespace !== 'admin.users_page.roles_panel') {
      return (key: string) => key;
    }
    return navigationState.locale === 'mk' ? translationFns.mk : translationFns.en;
  },
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

beforeEach(() => {
  navigationState.tenantId = 'tenant_xk';
  navigationState.locale = 'en';
  for (const mock of Object.values(rbacMocks)) mock.mockReset();

  rbacMocks.listBranches.mockResolvedValue({ success: true, data: [] });
  rbacMocks.listUserRoles.mockResolvedValue({ success: true, data: [] });
  rbacMocks.grantUserRole.mockResolvedValue({ success: true });
  rbacMocks.revokeUserRole.mockResolvedValue({ success: true });
  rbacMocks.createBranch.mockResolvedValue({ success: true });
  navigationMocks.refresh.mockReset();
});

export { navigationMocks, navigationState, rbacMocks };
