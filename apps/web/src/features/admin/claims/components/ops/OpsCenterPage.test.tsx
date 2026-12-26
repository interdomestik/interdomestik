import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OpsCenterResponse } from '../../types';
import OpsCenterPage from './OpsCenterPage';

const state = vi.hoisted(() => ({
  getSession: vi.fn(),
  getOpsCenterData: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: state.getSession } } }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
// The real `notFound()` and its rethrow; only the address of the page is given.
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/mk/admin/claims',
  useSearchParams: () => new URLSearchParams('view=ops&lifecycle=intake&page=2'),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: (namespace: string) => Promise.resolve((key: string) => `${namespace}.${key}`),
}));
// Real visibility policy; only the DB-backed loader is replaced.
vi.mock('../../server', async () => {
  const visibility = await vi.importActual<typeof import('../../server/claimVisibility')>(
    '../../server/claimVisibility'
  );
  return {
    canViewAdminClaims: visibility.canViewAdminClaims,
    resolveClaimsVisibility: visibility.resolveClaimsVisibility,
    getOpsCenterData: state.getOpsCenterData,
  };
});
vi.mock('./KPIHeader', () => ({ KPIHeader: () => <div data-testid="kpi-header" /> }));
vi.mock('./OpsDashboard', () => ({
  OpsDashboard: ({ claims }: { claims: unknown[] }) => (
    <div data-testid="ops-dashboard">{claims.length}</div>
  ),
}));

const NOT_FOUND = { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' };
const SUMMARY = { countOpen: 0, countNeedsAction: 0 };
const EMPTY_QUEUE: OpsCenterResponse = {
  kind: 'ok',
  kpis: {
    slaBreach: 0,
    unassigned: 0,
    stuck: 0,
    totalOpen: 0,
    waitingOnMember: 0,
    assignedToMe: 0,
    needsAction: 0,
  },
  prioritized: [],
  stats: { intake: 0, verification: 0, processing: 0, negotiation: 0, legal: 0, completed: 0 },
  assignees: [],
  unassignedSummary: SUMMARY,
  meSummary: SUMMARY,
  fetchedAt: '2026-12-25T08:00:00.000Z',
  hasMore: false,
};

function signIn(role: string) {
  state.getSession.mockResolvedValue({
    session: { id: 'session-1' },
    user: { id: 'user-1', tenantId: 'tenant-1', role },
  });
}

async function renderPage() {
  const element = await OpsCenterPage({ searchParams: Promise.resolve({ view: 'ops' }) });
  return render(element as ReactElement);
}

describe('OpsCenterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signIn('admin');
  });

  it('leaves an unexpected error to the admin error page without the text of the failure', async () => {
    const failure = Object.assign(new Error('Failed query: select ... params: ana@example.test'), {
      code: '57014',
    });
    state.getOpsCenterData.mockRejectedValue(failure);

    // Next writes the thrown error to the server log, so its text and cause must be clean too.
    const thrown = await renderPage().then(
      () => undefined,
      (error: unknown) => error
    );
    expect(thrown).toStrictEqual(new Error('Unexpected ops center page failure (SQLSTATE 57014)'));
    expect(thrown).not.toHaveProperty('cause');
    expect(document.body).not.toHaveTextContent('ana@example.test');
  });

  it('lets a refusal by role reach the not-found page before any read', async () => {
    signIn('member');

    await expect(renderPage()).rejects.toMatchObject(NOT_FOUND);
    expect(state.getOpsCenterData).not.toHaveBeenCalled();
  });

  it('answers a refusal by the loader as not found, not as a failed read', async () => {
    state.getOpsCenterData.mockResolvedValue({ kind: 'refused' });

    await expect(renderPage()).rejects.toMatchObject(NOT_FOUND);
  });

  it('shows a failed read with a retry of the same address, never an empty queue', async () => {
    state.getOpsCenterData.mockResolvedValue({ kind: 'error', error: 'read_failed' });
    await renderPage();

    expect(screen.getByRole('alert')).toHaveTextContent('admin.claims_page.read_failed');
    expect(screen.getByRole('link', { name: 'common.tryAgain' })).toHaveAttribute(
      'href',
      '/mk/admin/claims?view=ops&lifecycle=intake&page=2'
    );
    expect(screen.getByTestId('ops-center-page')).toBeInTheDocument();
    expect(screen.queryByTestId('kpi-header')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ops-dashboard')).not.toBeInTheDocument();
  });

  it('keeps a true empty queue distinct from a failed read', async () => {
    state.getOpsCenterData.mockResolvedValue(EMPTY_QUEUE);
    await renderPage();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('kpi-header')).toBeInTheDocument();
    expect(screen.getByTestId('ops-dashboard')).toHaveTextContent('0');
  });
});
