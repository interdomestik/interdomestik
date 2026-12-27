import mkAdminClaims from '@/messages/mk/admin-claims.json';
import mkClaims from '@/messages/mk/claims.json';
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hoisted, renderOverview } from './page.test-mocks';
import AdminOverviewPage from './page';

function openSummary() {
  const summary = screen.getByTestId('admin-home-summary');
  expect(summary).not.toHaveAttribute('open');
  fireEvent.click(within(summary).getByText('Преглед', { selector: 'summary span' }));
  expect(summary).toHaveAttribute('open');
  return summary;
}

const SESSION_AUTHORITY = Object.freeze({ authority: 'session-mk' });

describe('AdminOverviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.listFailedMock.mockResolvedValue({ success: false });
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
    await renderOverview();
    expect(screen.getByTestId('admin-home-ready')).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByTestId('admin-overview-kpis')).not.toBeVisible();
    const summary = openSummary();

    expect(hoisted.setRequestLocaleMock).toHaveBeenCalledWith('mk');
    expect(screen.getByText('Админ преглед')).toBeInTheDocument();
    expect(
      screen.queryByText('Системско здравје и оперативна акумулација.')
    ).not.toBeInTheDocument();
    expect(screen.getByText('Вкупно членови')).toBeInTheDocument();
    expect(screen.getByText('Пратено')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Барања по фаза · 2' })).toBeInTheDocument();
    expect(screen.getByText('Барања по филијала')).toBeInTheDocument();
    expect(screen.getByText('Филијала MK A (Главна)')).toBeInTheDocument();
    expect(screen.queryByText('MK Branch A (Main)')).not.toBeInTheDocument();
    for (const [id, value] of [
      ['members', '5'],
      ['agents', '4'],
      ['active-claims', '2'],
      ['updated-24h', '2'],
    ]) {
      expect(
        within(within(summary).getByTestId(`admin-overview-kpi-${id}`)).getByText(value)
      ).toBeVisible();
    }
    expect(
      within(within(summary).getByTestId('admin-overview-branch-row')).getByText('2')
    ).toBeVisible();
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

    await renderOverview();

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
      mkClaims.claims.memberCase.phase.check
    );
    expect(within(rows[3]!).getByText(mkClaims.claims.memberCase.phase.sent)).toBeInTheDocument();

    const total = rows.reduce((sum, row) => sum + Number(row.lastElementChild?.textContent), 0);
    expect(screen.getByRole('heading', { name: `Барања по фаза · ${total}` })).toBeVisible();
    expect(total).toBe(21);
    expect(within(rows[2]!).getByText(mkClaims.claims.memberCase.phase.court)).toBeVisible();
    expect(within(rows[4]!).getByText(mkClaims.claims.memberCase.phase.talks)).toBeVisible();
    expect(
      within(rows[6]!).getByText(mkAdminClaims.admin.claims_page.source.unknown)
    ).toBeVisible();
    for (const row of rows) {
      expect(row.querySelector('meter')).toHaveAttribute(
        'value',
        row.lastElementChild?.textContent
      );
      expect(row.querySelector('meter')).toHaveAttribute('max', '7');
    }

    openSummary();
    // The 24-hour window and the active total have no matching list filter: not linked.
    expect(within(screen.getByTestId('admin-overview-kpis')).queryByRole('link')).toBeNull();
    expect(
      within(screen.getByTestId('admin-overview-kpi-updated-24h')).getByText('3')
    ).toBeVisible();
    expect(
      within(screen.getByTestId('admin-overview-kpi-active-claims')).getByText('21')
    ).toBeVisible();
  });

  it.each([
    { read: { success: false }, count: '' },
    { read: { success: true }, count: '' },
    { read: { success: true, data: { items: [], cursor: null } }, count: '' },
    { read: { success: true, data: { items: [{}], cursor: { id: 'next' } } }, count: '' },
    { read: { success: true, data: { items: [{}, {}], cursor: null } }, count: '2' },
  ])('shows a queue number only when the read proves it ($count)', async ({ read, count }) => {
    hoisted.listFailedMock.mockResolvedValueOnce(read);
    await renderOverview();

    const links = screen.getAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/admin/claims',
      '/admin/claims?status=active&assigned=unassigned',
      '/admin/leads',
      '/admin/failed-deliveries',
    ]);
    expect(links.slice(1).map(link => link.querySelector('strong')?.textContent ?? '')).toEqual([
      '',
      '',
      count,
    ]);
    expect(hoisted.listFailedMock).toHaveBeenCalledExactlyOnceWith({ limit: 50 });
  });

  it.each([null, 'member', 'agent', 'staff'])('refuses %s before either read', async role => {
    hoisted.getSessionSafeMock.mockResolvedValue(
      role ? { user: { id: 'denied', role, tenantId: 'tenant_mk' } } : null
    );
    await AdminOverviewPage({ params: Promise.resolve({ locale: 'mk' }) });
    expect(hoisted.notFoundMock).toHaveBeenCalledOnce();
    expect(hoisted.authorizeSessionUserTenantMock).not.toHaveBeenCalled();
    expect(hoisted.getAdminOverviewDataMock).not.toHaveBeenCalled();
    expect(hoisted.listFailedMock).not.toHaveBeenCalled();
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
    expect(hoisted.listFailedMock).not.toHaveBeenCalled();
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
