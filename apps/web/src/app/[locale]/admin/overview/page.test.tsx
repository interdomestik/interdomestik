import mkAdminDashboard from '@/messages/mk/admin-dashboard.json';
import mkClaims from '@/messages/mk/claims.json';
import { render, screen, within } from '@testing-library/react';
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

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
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

  it('links only stage rows whose claims-list lifecycle filter holds exactly that status', async () => {
    hoisted.getAdminOverviewDataMock.mockResolvedValueOnce({
      kpis: { totalMembers: 5, totalAgents: 4, totalActiveClaims: 21, claimsUpdatedLast24h: 3 },
      claimsByStage: [
        { stage: 'verification', count: 7 },
        { stage: 'evaluation', count: 5 },
        { stage: 'court', count: 2 },
        { stage: 'submitted', count: 4 },
        { stage: 'negotiation', count: 1 },
        { stage: 'submitted_to_airline', count: 1 },
        { stage: 'unknown', count: 1 },
      ],
      claimsByBranch: [],
    });

    render(await AdminOverviewPage({ params: Promise.resolve({ locale: 'mk' }) }));

    const rows = screen.getAllByTestId('admin-overview-stage-row');
    const hrefs = rows.map(row => within(row).queryByRole('link')?.getAttribute('href') ?? null);
    expect(hrefs).toEqual([
      '/admin/claims?lifecycle=verification',
      '/admin/claims?lifecycle=processing',
      '/admin/claims?lifecycle=legal',
      // Safe fallback: the intake filter also lists drafts and the negotiation filter joins two
      // statuses, so these counts would not match the queue; they stay plain text.
      null,
      null,
      null,
      null,
    ]);
    expect(rows.map(row => row.lastElementChild?.textContent)).toEqual([
      '7',
      '5',
      '2',
      '4',
      '1',
      '1',
      '1',
    ]);
    expect(within(rows[0]!).getByRole('link')).toHaveTextContent(
      mkClaims.claims.stage.verification
    );
    expect(within(rows[3]!).getByText(mkClaims.claims.stage.submitted)).toBeInTheDocument();

    // The 24-hour window and the active total have no matching list filter: not linked.
    expect(within(screen.getByTestId('admin-overview-kpis')).queryByRole('link')).toBeNull();
    expect(
      within(screen.getByTestId('admin-overview-kpi-updated-24h')).getByText('3')
    ).toBeVisible();
    expect(
      within(screen.getByTestId('admin-overview-kpi-active-claims')).getByText('21')
    ).toBeVisible();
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
