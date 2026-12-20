import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaimOperationalRow } from '../../types';

const nav = vi.hoisted(() => ({ search: '' }));

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}:${key}`,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));
// The locale-aware Link renders an anchor; navigation itself is not under test.
vi.mock('@/i18n/routing', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('./WorkCenter', () => ({
  WorkCenter: () => <section data-testid="work-center" />,
}));

import { OpsDashboard } from './OpsDashboard';

const kpis = {
  slaBreach: 0,
  unassigned: 0,
  stuck: 0,
  totalOpen: 3,
  waitingOnMember: 0,
  assignedToMe: 0,
  needsAction: 1,
};

function renderDashboard() {
  return render(
    <OpsDashboard
      kpis={kpis}
      claims={[] as ClaimOperationalRow[]}
      hasMore={false}
      page={0}
      assignees={[{ staffId: 's1', name: null, email: null, countOpen: 2, countNeedsAction: 0 }]}
      unassignedSummary={{ countOpen: 0, countNeedsAction: 0 }}
      meSummary={{ countOpen: 0, countNeedsAction: 0 }}
    />
  );
}

function hrefOf(testId: string) {
  const href = screen.getByTestId(testId).getAttribute('href');
  expect(href).not.toBeNull();
  return new URL(href as string, 'http://staging.invalid');
}

describe('OpsDashboard mobile queue navigation', () => {
  beforeEach(() => {
    nav.search = 'view=ops';
  });

  it('stacks toggle, sidebar and results below md and keeps the desktop row', () => {
    const { container } = renderDashboard();
    const shell = container.firstElementChild as HTMLElement;
    const toggle = screen.getByRole('button', { name: 'common:filter' });
    const sidebar = screen.getByTestId('queue-sidebar');
    const results = screen.getByTestId('work-center');

    expect(shell.className).toContain('flex-col');
    expect(shell.className).toContain('md:flex-row');
    expect(shell.children).toHaveLength(3);
    expect(shell.children[0].contains(toggle)).toBe(true);
    expect(shell.children[1]).toBe(sidebar);
    expect(shell.children[2]).toBe(results);
  });

  it('opens the same existing queue links, which keep the ops view and set the filter', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const toggle = screen.getByRole('button', { name: 'common:filter' });

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByTestId('queue-needs-action')).toHaveLength(1);
    expect(screen.getByTestId('queue-needs-action').tagName).toBe('A');

    const target = hrefOf('queue-needs-action');
    expect(target.pathname).toBe('/admin/claims');
    expect(target.searchParams.get('view')).toBe('ops');
    expect(target.searchParams.get('priority')).toBe('needs_action');

    const staff = hrefOf('queue-staff-s1');
    expect(staff.searchParams.get('view')).toBe('ops');
    expect(staff.searchParams.get('assignee')).toBe('staff:s1');
    expect(screen.getByTestId('queue-staff-s1').textContent).toContain(
      'admin.claims_page.ops_center:queue.unknown_staff'
    );
  });

  it('falls back to the unfiltered first page when the active queue link is followed again', async () => {
    nav.search = 'view=ops&priority=needs_action&page=2';
    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole('button', { name: 'common:filter' }));
    const fallback = hrefOf('queue-needs-action');
    expect(fallback.pathname).toBe('/admin/claims');
    expect(fallback.searchParams.get('view')).toBe('ops');
    expect(fallback.searchParams.has('priority')).toBe(false);
    expect(fallback.searchParams.has('page')).toBe(false);
  });
});
