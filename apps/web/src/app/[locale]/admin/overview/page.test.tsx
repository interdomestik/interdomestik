import mkAdminDashboard from '@/messages/mk/admin-dashboard.json';
import mkClaims from '@/messages/mk/claims.json';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminOverviewPage from './page';

type MockSession = {
  user: {
    id: string;
    role: string;
    tenantId: string;
    branchId?: string | null;
  };
};

function getTranslationValue(source: unknown, key: string): string {
  const value = key.split('.').reduce<unknown>((current, segment) => {
    if (current && typeof current === 'object' && segment in current) {
      return (current as Record<string, unknown>)[segment];
    }

    return undefined;
  }, source);

  return typeof value === 'string' ? value : key;
}

const hoisted = vi.hoisted(() => ({
  getSessionSafeMock: vi.fn<() => Promise<MockSession>>(async () => ({
    user: { id: 'admin-mk', role: 'admin', tenantId: 'tenant_mk' },
  })),
  authorizeSessionUserTenantMock: vi.fn(),
  getAdminOverviewDataMock: vi.fn(async () => ({
    kpis: {
      totalMembers: 5,
      totalAgents: 4,
      totalActiveClaims: 2,
      claimsUpdatedLast24h: 2,
    },
    claimsByStage: [{ stage: 'submitted', count: 2 }],
    claimsByBranch: [{ branchId: 'mk_branch_a', branchName: 'MK Branch A (Main)', count: 2 }],
  })),
  notFoundMock: vi.fn(() => null),
  redirectMock: vi.fn(() => null),
  setRequestLocaleMock: vi.fn(),
}));

vi.mock('@/components/shell/session', () => ({
  getSessionSafe: hoisted.getSessionSafeMock,
}));

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionUserTenant: hoisted.authorizeSessionUserTenantMock,
}));

vi.mock('@/features/admin/overview/server/get-admin-overview-data', () => ({
  getAdminOverviewData: hoisted.getAdminOverviewDataMock,
}));

vi.mock('next/navigation', () => ({
  notFound: hoisted.notFoundMock,
  redirect: hoisted.redirectMock,
}));

vi.mock('next-intl/server', () => ({
  getTranslations: async (options?: { locale?: 'mk'; namespace?: string } | string) => {
    const namespace = typeof options === 'string' ? options : options?.namespace;

    switch (namespace) {
      case 'admin.dashboardOverview':
        return (key: string) => getTranslationValue(mkAdminDashboard.admin.dashboardOverview, key);
      case 'claims.stage':
        return (key: string) => getTranslationValue(mkClaims.claims.stage, key);
      default:
        return (key: string) => key;
    }
  },
  setRequestLocale: hoisted.setRequestLocaleMock,
}));

const SESSION_AUTHORITY = Object.freeze({ authority: 'session-mk' });

describe('AdminOverviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getSessionSafeMock.mockResolvedValue({
      user: {
        id: 'admin-mk',
        role: 'admin',
        tenantId: 'tenant_mk',
      },
    });
    hoisted.authorizeSessionUserTenantMock.mockResolvedValue(SESSION_AUTHORITY);
  });

  it('renders Macedonian copy for the MK locale route', async () => {
    const tree = await AdminOverviewPage({
      params: Promise.resolve({ locale: 'mk' }),
    });

    render(tree);

    expect(hoisted.setRequestLocaleMock).toHaveBeenCalledWith('mk');
    expect(screen.getByText('Админ преглед')).toBeInTheDocument();
    expect(screen.getByText('Системско здравје и оперативна акумулација.')).toBeInTheDocument();
    expect(screen.getByText('Вкупно членови')).toBeInTheDocument();
    expect(screen.getByText('Поднесено')).toBeInTheDocument();
    expect(screen.getByText('Барања по фаза')).toBeInTheDocument();
    expect(screen.getByText('Барања по филијала')).toBeInTheDocument();
    expect(screen.getByText('Филијала MK A (Главна)')).toBeInTheDocument();
    expect(screen.queryByText('MK Branch A (Main)')).not.toBeInTheDocument();
    expect(hoisted.authorizeSessionUserTenantMock).toHaveBeenCalledWith('admin-mk');
    expect(hoisted.getAdminOverviewDataMock).toHaveBeenCalledWith(SESSION_AUTHORITY);
  });

  it('fails closed without reading aggregates when the request session grants no authority', async () => {
    hoisted.authorizeSessionUserTenantMock.mockResolvedValue(null);

    await AdminOverviewPage({ params: Promise.resolve({ locale: 'mk' }) });

    expect(hoisted.notFoundMock).toHaveBeenCalledOnce();
    expect(hoisted.getAdminOverviewDataMock).not.toHaveBeenCalled();
  });

  it('redirects a branch manager to the assigned branch without reading tenant aggregates', async () => {
    hoisted.getSessionSafeMock.mockResolvedValue({
      user: {
        id: 'manager-mk',
        role: 'branch_manager',
        tenantId: 'tenant_mk',
        branchId: 'mk branch/a',
      },
    });

    await AdminOverviewPage({ params: Promise.resolve({ locale: 'mk' }) });

    expect(hoisted.redirectMock).toHaveBeenCalledWith('/mk/admin/branches/mk%20branch%2Fa');
    expect(hoisted.getAdminOverviewDataMock).not.toHaveBeenCalled();
  });

  it.each([null, '', '   '])(
    'fails closed for a branch manager without a usable branch assignment (%j)',
    async branchId => {
      hoisted.getSessionSafeMock.mockResolvedValue({
        user: {
          id: 'manager-mk',
          role: 'branch_manager',
          tenantId: 'tenant_mk',
          branchId,
        },
      });

      await AdminOverviewPage({ params: Promise.resolve({ locale: 'mk' }) });

      expect(hoisted.notFoundMock).toHaveBeenCalledOnce();
      expect(hoisted.redirectMock).not.toHaveBeenCalled();
      expect(hoisted.getAdminOverviewDataMock).not.toHaveBeenCalled();
    }
  );
});
