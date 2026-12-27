import mkAdminClaims from '@/messages/mk/admin-claims.json';
import mkClaims from '@/messages/mk/claims.json';
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hoisted, renderOverview } from './page.test-mocks';
import AdminOverviewPage from './page';

function openPhases() {
  const panel = screen.getByTestId('admin-overview-by-stage');
  expect(panel).not.toHaveAttribute('open');
  fireEvent.click(panel.querySelector('summary')!);
  expect(panel).toHaveAttribute('open');
  return panel;
}

function openSummary() {
  const summary = screen.getByTestId('admin-home-summary');
  expect(summary).not.toHaveAttribute('open');
  fireEvent.click(within(summary).getByText('Преглед', { selector: 'summary span' }));
  expect(summary).toHaveAttribute('open');
  return summary;
}

const SESSION_AUTHORITY = Object.freeze({ authority: 'session-mk' });
const UNASSIGNED_QUEUE = '/admin/claims?status=active&assigned=unassigned';
const PAYMENT_QUEUE = '/admin/leads';
const FAILED_QUEUE = '/admin/failed-deliveries';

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
    const phases = openPhases();

    expect(hoisted.setRequestLocaleMock).toHaveBeenCalledWith('mk');
    expect(screen.getByText('Администрација')).toBeInTheDocument();
    expect(
      screen.queryByText('Системско здравје и оперативна акумулација.')
    ).not.toBeInTheDocument();
    expect(screen.getByText('Вкупно членови')).toBeInTheDocument();
    expect(screen.getByText('Пратено')).toBeInTheDocument();
    expect(phases.querySelector('summary')).toHaveTextContent('Случаи по фаза 2');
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

  it('combines sent statuses in phase order and links only exact claims-list filters', async () => {
    hoisted.getAdminOverviewDataMock.mockResolvedValueOnce({
      kpis: { totalMembers: 5, totalAgents: 4, totalActiveClaims: 108, claimsUpdatedLast24h: 3 },
      claimsByStage: [
        { stage: 'submitted', count: 54 },
        { stage: 'court', count: 32 },
        { stage: 'negotiation', count: 8 },
        { stage: 'verification', count: 7 },
        { stage: 'evaluation', count: 5 },
        { stage: 'submitted_to_airline', count: 1 },
        { stage: 'unknown', count: 1 },
      ],
      claimsByBranch: [],
      queueCounts: { unassignedClaims: 0, paymentVerification: 0 },
      oldestUnassignedClaim: null,
      verificationPreview: [],
    });

    await renderOverview();
    const phases = openPhases();
    const rows = within(phases).getAllByTestId('admin-overview-stage-row');
    const hrefs = rows.map(row => within(row).queryByRole('link')?.getAttribute('href') ?? null);
    expect(hrefs).toEqual([
      null, // Neither intake nor negotiation matches the two sent statuses.
      '/admin/claims?lifecycle=verification',
      '/admin/claims?lifecycle=processing',
      null, // The negotiation filter includes submitted_to_airline.
      '/admin/claims?lifecycle=legal',
      null,
    ]);
    expect(rows.map(row => row.lastElementChild?.textContent)).toEqual([
      '55',
      '7',
      '5',
      '8',
      '32',
      '1',
    ]);
    expect(within(rows[1]!).getByRole('link')).toHaveTextContent(
      mkClaims.claims.memberCase.phase.check
    );
    expect(within(rows[0]!).getByText(mkClaims.claims.memberCase.phase.sent)).toBeInTheDocument();
    expect(screen.getAllByText(mkClaims.claims.memberCase.phase.sent)).toHaveLength(1);

    const total = rows.reduce((sum, row) => sum + Number(row.lastElementChild?.textContent), 0);
    expect(phases.querySelector('summary')).toHaveTextContent(`Случаи по фаза ${total}`);
    expect(total).toBe(108);
    expect(within(rows[4]!).getByText(mkClaims.claims.memberCase.phase.court)).toBeVisible();
    expect(within(rows[3]!).getByText(mkClaims.claims.memberCase.phase.talks)).toBeVisible();
    expect(
      within(rows[5]!).getByText(mkAdminClaims.admin.claims_page.source.unknown)
    ).toBeVisible();
    for (const row of rows) {
      expect(row.querySelector('meter')).toHaveAttribute(
        'value',
        row.lastElementChild?.textContent
      );
      expect(row.querySelector('meter')).toHaveAttribute('max', '55');
    }

    openSummary();
    // The 24-hour window and the active total have no matching list filter: not linked.
    expect(within(screen.getByTestId('admin-overview-kpis')).queryByRole('link')).toBeNull();
    expect(
      within(screen.getByTestId('admin-overview-kpi-updated-24h')).getByText('3')
    ).toBeVisible();
    expect(
      within(screen.getByTestId('admin-overview-kpi-active-claims')).getByText('108')
    ).toBeVisible();
  });

  it.each([
    { read: { success: false }, count: '', primaryHref: FAILED_QUEUE },
    { read: { success: true }, count: '', primaryHref: FAILED_QUEUE },
    {
      read: { success: true, data: { items: [], cursor: null } },
      count: '0',
      primaryHref: '/admin/claims',
    },
    {
      read: { success: true, data: { items: [{}], cursor: { id: 'next' } } },
      count: '',
      primaryHref: FAILED_QUEUE,
    },
    {
      read: { success: true, data: { items: [{}, {}], cursor: null } },
      count: '2',
      primaryHref: FAILED_QUEUE,
    },
  ])(
    'shows a failed-message count only for a complete read ($count)',
    async ({ read, count, primaryHref }) => {
      hoisted.listFailedMock.mockResolvedValueOnce(read);
      await renderOverview();
      const primary = within(screen.getByTestId('admin-home-primary'));
      expect(primary.getByRole('link')).toHaveAttribute('href', primaryHref);
      const failed = screen.getByTestId('admin-home-failed');
      expect(failed).not.toHaveAttribute('open');
      expect(failed.querySelector('summary strong')?.textContent ?? '').toBe(count);
      expect(failed.querySelector('a')).toHaveAttribute('href', FAILED_QUEUE);
      expect(primary.getByRole('heading')).toHaveTextContent(
        primaryHref === '/admin/claims' ? 'Нема работа на чекање' : 'Неуспешни пораки'
      );
      expect(primary.getByRole('heading')).not.toHaveTextContent(' · ');
      expect(Boolean(primary.queryByText('Неуспешните пораки не можеа да се вчитаат.'))).toBe(
        !('data' in read)
      );
      expect(hoisted.listFailedMock).toHaveBeenCalledExactlyOnceWith({ limit: 50 });
    }
  );

  it.each([
    [55, 3, '/admin/claims/oldest%2Fcase', '3'],
    [0, 3, PAYMENT_QUEUE, '3'],
    [0, '100+', PAYMENT_QUEUE, '100+'],
  ] as const)(
    'prioritizes the first nonempty work queue with %i unassigned claims',
    async (unassignedClaims, paymentVerification, href, count) => {
      const overview = await hoisted.getAdminOverviewDataMock();
      hoisted.getAdminOverviewDataMock.mockResolvedValueOnce({
        ...overview,
        queueCounts: { unassignedClaims, paymentVerification },
        oldestUnassignedClaim: unassignedClaims
          ? { id: 'oldest/case', title: 'Отворен случај' }
          : null,
      });
      hoisted.listFailedMock.mockResolvedValueOnce({
        success: true,
        data: { items: [{}, {}], cursor: null },
      });

      await renderOverview();
      const primary = within(screen.getByTestId('admin-home-primary'));
      expect(primary.getByRole('link')).toHaveAttribute('href', href);
      expect(primary.getByRole('heading')).toHaveTextContent(
        unassignedClaims ? 'Отворен случај' : 'Уплати за проверка'
      );
      expect(screen.queryAllByText('55 недоделени случаи')).toHaveLength(unassignedClaims ? 1 : 0);
      expect(
        screen.getByTestId('admin-home-payments').querySelector('summary strong')
      ).toHaveTextContent(count);
      expect(
        screen.getByTestId('admin-home-failed').querySelector('summary strong')
      ).toHaveTextContent('2');
      expect(openSummary().querySelector('a')).toHaveAttribute('href', UNASSIGNED_QUEUE);
    }
  );

  it('propagates an overview queue read failure', async () => {
    const failure = new Error('Queue read failed');
    hoisted.getAdminOverviewDataMock.mockRejectedValueOnce(failure);
    await expect(renderOverview()).rejects.toBe(failure);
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
