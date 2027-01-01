import claimMessages from '@/messages/sq/admin-claims.json';
import sq from '@/messages/sq/admin-branches.json';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentPropsWithoutRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { computeHealthScore } from '../../../health/health-model';
import type { BranchDashboardV2Data } from '../server/branch-dashboard-v2-types';
import { BranchHome } from './BranchHome';

vi.unmock('next-intl');
vi.mock('@/i18n/routing', () => ({
  Link: ({
    prefetch: _prefetch,
    ...props
  }: ComponentPropsWithoutRef<'a'> & { prefetch?: boolean }) => <a {...props} />,
}));

const kpis = { openClaims: 9, cashPending: 2, slaBreaches: 0, totalMembers: 20, totalAgents: 3 };
const base: BranchDashboardV2Data = {
  branch: { id: 'branch-a', name: 'Dega e Prishtinës', code: 'A', isActive: true, currency: 'EUR' },
  health: { ...computeHealthScore({ ...kpis, isActive: true }), count: 100 },
  kpis,
  staffLoad: [],
  agentHealth: [],
  pipeline: [],
};

function renderHome(overrides: Partial<BranchDashboardV2Data> = {}) {
  return render(
    <NextIntlClientProvider
      locale="sq"
      messages={{ admin: { ...sq.admin, ...claimMessages.admin } }}
      timeZone="UTC"
    >
      <BranchHome data={{ ...base, ...overrides }} back={null} />
    </NextIntlClientProvider>
  );
}

function person(id: string, name: string, workload: number) {
  return { id, name, workload, severity: 'healthy' as const };
}

describe('BranchHome', () => {
  it('shows one heading, a quiet state, no staff, and plain counts with no matching queues', () => {
    renderHome();

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(base.branch.name);
    expect(screen.getByTestId('branch-home-calm')).toHaveTextContent('Nuk ka raste të vonuara');
    expect(screen.queryByTestId('branch-home-late')).not.toBeInTheDocument();
    expect(screen.getByText(sq.admin.branches.staff_load.no_staff)).toBeVisible();
    expect(screen.queryByTestId('branch-home-load-fill')).not.toBeInTheDocument();

    const summary = screen.getByRole('region', { name: 'Përmbledhja e degës' });
    const openCases = within(summary).getByTestId('branch-kpi-open-claims');
    expect(within(openCases).getByRole('term')).toHaveTextContent('Raste të hapura (me drafte)');
    expect(within(summary).getAllByRole('link')).toHaveLength(2);
    const lateLink = within(summary).getByRole('link', { name: 'Raste të vonuara' });
    expect(lateLink).toHaveAttribute('href', '#branch-late-cases');
    expect(document.getElementById('branch-late-cases')).toContainElement(
      screen.getByTestId('branch-home-calm')
    );
    expect(
      within(summary)
        .getAllByRole('definition')
        .map(row => row.textContent)
    ).toEqual(['9', '2', '0']);
    for (const panel of ['agent-health', 'pipeline', 'alerts', 'operational']) {
      expect(screen.getByTestId(`branch-home-${panel}`)).not.toHaveAttribute('open');
    }
  });

  it('makes the reported oldest case the only case link and keeps the full title', () => {
    const title = 'Xhami i përparmë i thyer '.repeat(8).trim();
    renderHome({ kpis: { ...kpis, slaBreaches: 2 }, oldestLateCase: { id: 'oldest/x', title } });

    const hero = screen.getByTestId('branch-home-late');
    expect(within(hero).getByText(/Dorëzuar.*Krijuar më.*>\s*30 ditë/)).toBeVisible();
    expect(within(hero).getByRole('heading', { name: title })).toBeVisible();
    expect(within(hero).getByRole('link', { name: 'Shih rastin e vonuar' })).toHaveAttribute(
      'href',
      '/admin/claims/oldest%2Fx?fromBranch=1'
    );
    expect(hero.querySelector('svg[focusable=false]')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('branch-kpi-sla-breaches')).toHaveTextContent('2');
    expect(screen.queryByTestId('branch-home-calm')).not.toBeInTheDocument();
  });

  it('keeps long names and scales every bar against the largest visible workload', () => {
    const branchName = 'DegaMeEmërTëGjatë'.repeat(12);
    const personName = 'PërgjegjësiMeEmërTëGjatë'.repeat(10);
    renderHome({
      branch: { ...base.branch, name: branchName },
      staffLoad: [person('b', 'B', 3), person('a', personName, 5), person('c', 'C', 1)],
    });

    expect(screen.getByRole('heading', { name: branchName })).toBeVisible();
    const team = screen.getByRole('region', { name: 'Raste aktive të caktuara' });
    expect(screen.getByRole('link', { name: 'Raste aktive të caktuara' })).toHaveAttribute(
      'href',
      '#' + team.id
    );
    expect(team.id).toBe('branch-team-load');
    const rows = within(team).getAllByTestId('branch-home-person');
    expect(rows[0]).toHaveTextContent(personName);
    expect(rows.map(row => within(row).getByTestId('branch-home-person-load').textContent)).toEqual(
      ['5', '3', '1']
    );
    const bars = screen.getAllByTestId('branch-home-load-fill');
    expect(bars.map(bar => bar.style.width)).toEqual(['100%', '60%', '20%']);
    expect(new Set(bars.map(bar => bar.className)).size).toBe(1);
  });

  it('preserves the overdue notice for an opaque id that has no detail URL', () => {
    renderHome({
      kpis: { ...kpis, slaBreaches: 1 },
      oldestLateCase: { id: '..', title: 'Oldest case' },
    });

    const hero = screen.getByTestId('branch-home-late');
    expect(within(hero).getByRole('heading', { name: 'Oldest case' })).toBeVisible();
    expect(within(hero).queryByRole('link')).not.toBeInTheDocument();
  });

  it('says there is no workload and renders an empty bar for each person at zero', () => {
    renderHome({ staffLoad: [person('a', 'A', 0), person('b', 'B', 0)] });
    expect(screen.getByText('Pa ngarkesë')).toBeVisible();
    expect(screen.getAllByTestId('branch-home-load-fill').map(bar => bar.style.width)).toEqual([
      '0%',
      '0%',
    ]);
  });
});
