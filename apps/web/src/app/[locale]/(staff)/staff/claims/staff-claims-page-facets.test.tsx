import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageMocks as mocks, queueFixture, setPageCopy } from './staff-claims-page.test-mocks';

import agentClaimsCatalog from '@/messages/en/agent-claims.json';
import claimsTrackingCatalog from '@/messages/en/claims-tracking.json';

// Page-level wiring of the rebuilt queue: which empty state, which heading levels and which
// settled summary the page itself chooses (the component tests supply these as inputs).
vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: Readonly<{ children: ReactNode; href: string; prefetch?: boolean }>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
setPageCopy('en', { ...agentClaimsCatalog, ...claimsTrackingCatalog });

import StaffClaimsPage from './_core.entry';

const queueClaim: StaffClaimsListItem = {
  id: 'claim-1',
  claimNumber: null,
  companyName: null,
  title: 'Rast',
  status: 'verification',
  stageLabel: 'Verification',
  updatedAt: '2026-09-27T22:30:00.000Z',
  memberName: 'Anëtar',
  memberNumber: null,
  staffId: null,
  isDiasporaOrigin: false,
  diasporaCountry: null,
};

async function renderPage(searchParams: Record<string, string> = {}) {
  render(
    await StaffClaimsPage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve(searchParams),
    })
  );
}

describe('assigned staff queue facets', () => {
  beforeEach(() => {
    mocks.authorize.mockReset().mockResolvedValue(mintTestTenantAuthority('tenant-ks'));
    mocks.getSession.mockReset().mockResolvedValue({
      user: { id: 'user-1', role: 'staff', tenantId: 'tenant-ks', branchId: 'branch-1' },
    });
    mocks.getClaims.mockReset();
    mocks.countClaims.mockReset();
  });

  it('keeps the queue-wide late card on page 2 and combines the facet, search and pagination', async () => {
    const oldest = { ...queueClaim, id: 'oldest', claimNumber: 'CLM-KS-2026-000004' };
    mocks.getClaims.mockResolvedValueOnce(
      queueFixture({
        claims: [{ ...queueClaim, id: 'newer', staffId: 'user-1' }],
        page: 2,
        counts: { all: 46, office: 45, member: 1, late: 41 },
        oldestLate: {
          id: oldest.id,
          title: oldest.title,
          claimNumber: oldest.claimNumber,
          dueAt: '2026-09-25T09:00:00.000Z',
          source: 'case_register',
        },
        attention: {
          newer: {
            nextActor: 'staff',
            task: 'register',
            overdueFollowUpDueAt: '2026-09-28T09:00:00.000Z',
            overdueFollowUpSource: 'case_register',
          },
        },
      })
    );
    await renderPage({ page: '2', search: 'Case', view: 'late' });

    const facet = screen.getByTestId('staff-claims-page-filter-late');
    expect(screen.getByTestId('staff-claims-page-filters').firstElementChild).toBe(facet);
    expect(facet).toHaveAttribute('aria-current', 'true');
    expect(facet).toHaveAttribute('href', '/staff/claims?search=Case&view=late');
    expect(facet.querySelector('b')).toHaveTextContent('41');
    const lateCard = within(screen.getByTestId('staff-claims-late-case'));
    expect(lateCard.getByRole('heading')).toHaveTextContent('Rast · 04');
    expect(lateCard.getAllByRole('link')).toHaveLength(1);
    expect(lateCard.getByRole('link')).toHaveAttribute(
      'href',
      '/staff/claims/oldest#staff-claim-case-basis'
    );
    expect(within(screen.getByTestId('staff-claims-task-link')).getByRole('link')).toHaveAttribute(
      'href',
      '/staff/claims/newer#staff-claim-case-basis'
    );
    expect(screen.getByTestId('staff-claims-page-next')).toHaveAttribute(
      'href',
      '/en/staff/claims?search=Case&view=late&page=3'
    );
    expect(
      within(screen.getByTestId('staff-claims-search-form')).getByRole('link')
    ).toHaveAttribute('href', '/staff/claims?view=late');
    expect(
      screen.getByTestId('staff-claims-search-form').querySelector('input[name="view"]')
    ).toHaveValue('late');
    expect(mocks.getClaims).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        search: 'Case',
        limit: 20,
        queue: expect.objectContaining({ page: 2, view: 'late' }),
      })
    );
    expect(mocks.countClaims).not.toHaveBeenCalled();
  });

  it('shows a member deadline as late without moving the case to the office group', async () => {
    const dueAt = '2026-09-28T09:00:00.000Z';
    mocks.getClaims.mockResolvedValueOnce(
      queueFixture({
        claims: [{ ...queueClaim, staffId: 'user-1' }],
        counts: { all: 1, office: 0, member: 1, late: 1 },
        oldestLate: {
          id: queueClaim.id,
          title: queueClaim.title,
          claimNumber: null,
          dueAt,
          source: 'member_request',
        },
        attention: {
          'claim-1': {
            nextActor: 'member',
            task: 'contact',
            overdueFollowUpDueAt: dueAt,
            deadline: { dueAt, source: 'member_request' },
          },
        },
      })
    );
    await renderPage();
    expect(screen.getByTestId('staff-claims-late-deadline')).toHaveTextContent('Member deadline');
    expect(
      screen.getByTestId('staff-claims-page-filter-late').querySelector('b')
    ).toHaveTextContent('1');
    expect(screen.getByTestId('staff-claims-group-member')).toBeInTheDocument();
    expect(screen.getByTestId('staff-claim-overdue-follow-up')).toBeInTheDocument();
    expect(within(screen.getByTestId('staff-claims-task-link')).getByRole('link')).toHaveAttribute(
      'href',
      '/staff/claims/claim-1#staff-claim-requests'
    );
  });

  it('propagates a failed staff list read without constructing the page counts', async () => {
    mocks.getClaims.mockRejectedValueOnce(new Error('queue read failed'));
    await expect(renderPage()).rejects.toThrow('queue read failed');
    expect(mocks.countClaims).not.toHaveBeenCalled();
  });

  it('qualifies capped counts and stops pagination at the last scanned page', async () => {
    mocks.getClaims.mockResolvedValueOnce(
      queueFixture({
        capped: true,
        page: 100,
        counts: { all: 2000, office: 1995, member: 5, late: 0 },
        claims: [queueClaim],
      })
    );
    await renderPage({ page: '101' });
    expect(screen.getByTestId('staff-claims-page-filter-all')).toHaveTextContent('2,000+');
    expect(screen.getByTestId('staff-claims-page-filter-member')).toHaveTextContent('5+');
    expect(screen.getByRole('status')).toHaveTextContent('2,000+');
    expect(screen.getByText(/Search or use filters to narrow/)).toBeVisible();
    expect(screen.queryByTestId('staff-claims-page-next')).not.toBeInTheDocument();
    const unassigned = within(screen.getByTestId('staff-claims-row'));
    expect(unassigned.queryByText('Assign someone responsible')).not.toBeInTheDocument();
    expect(unassigned.getByRole('link', { name: 'Open case' })).toHaveAttribute(
      'href',
      '/staff/claims/claim-1'
    );
  });

  it.each([undefined, 'Oldest fixture'])(
    'shows the only overdue case with search %s',
    async search => {
      const oldest = { ...queueClaim, id: 'oldest', title: 'Oldest fixture', staffId: 'user-1' };
      mocks.getClaims.mockResolvedValueOnce(
        queueFixture({
          capped: !search,
          counts: { all: search ? 1 : 2000, office: search ? 1 : 2000, member: 0, late: 1 },
          oldestLate: { ...oldest, dueAt: '2026-03-08T10:00:00.000Z', source: 'case_register' },
          claims: [oldest],
        })
      );
      await renderPage(search === undefined ? { view: 'late' } : { view: 'late', search });
      const card = within(screen.getByTestId('staff-claims-late-case'));
      expect(card.getByRole('heading')).toHaveTextContent('Oldest fixture');
      expect(card.getByRole('link')).toHaveAttribute(
        'href',
        '/staff/claims/oldest#staff-claim-case-basis'
      );
      expect(
        screen.getByTestId('staff-claims-page-filter-late').querySelector('b')?.textContent
      ).toBe('1');
      expect(mocks.getClaims).toHaveBeenCalledWith(expect.objectContaining({ search }));
    }
  );

  it.each([0, 1])('shows %s overdue cases found when 2001 cases are assigned', async lateCount => {
    const casesScanned = 2000;
    mocks.getClaims.mockResolvedValueOnce(
      queueFixture({
        capped: true,
        assignedCap: casesScanned,
        counts: { all: casesScanned, office: casesScanned, member: 0, late: lateCount },
        claims: lateCount === 0 ? [] : [{ ...queueClaim, staffId: 'user-1' }],
      })
    );
    await renderPage({ view: 'late' });
    expect(
      screen.getByTestId('staff-claims-page-filter-late').querySelector('b')?.textContent
    ).toBe(`${lateCount}+`);
    const card = within(screen.getByTestId('staff-claims-late-case'));
    expect(card.getByRole('heading')).toHaveTextContent('Overdue check incomplete');
    expect(card.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByTestId('page-title')).toHaveTextContent(/^Staff cases$/);
    expect(screen.queryByText('No claims match the current filters')).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('staff-claims-row')).toHaveLength(lateCount);
    if (lateCount === 0) {
      expect(screen.getByTestId('staff-claims-empty')).toHaveTextContent(
        'Up to 2,000 cases checked. Search or use filters to narrow the list.'
      );
    }
    expect(screen.queryByText(/Cases shown/)).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-claims-results-count')).not.toHaveTextContent('0+');
    expect(screen.getByTestId('staff-claims-results-count')).toHaveTextContent(
      /^Overdue check incomplete$/
    );
  });
});
