import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { formatPilotDateTime } from '@/lib/utils/date';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import deCatalog from '@/messages/de/agent-claims.json';
import enCatalog from '@/messages/en/agent-claims.json';
import mkCatalog from '@/messages/mk/agent-claims.json';
import sqCatalog from '@/messages/sq/agent-claims.json';
import srCatalog from '@/messages/sr/agent-claims.json';
import deTracking from '@/messages/de/claims-tracking.json';
import enTracking from '@/messages/en/claims-tracking.json';
import mkTracking from '@/messages/mk/claims-tracking.json';
import sqTracking from '@/messages/sq/claims-tracking.json';
import srTracking from '@/messages/sr/claims-tracking.json';
import { pageMocks as mocks, setPageCopy } from './staff-claims-page.test-mocks';

const catalogs = {
  de: [deCatalog, deTracking],
  en: [enCatalog, enTracking],
  mk: [mkCatalog, mkTracking],
  sq: [sqCatalog, sqTracking],
  sr: [srCatalog, srTracking],
} as const;

vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    children: ReactNode;
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
import StaffClaimsPage from './_core.entry';

const authority = mintTestTenantAuthority('tenant-ks');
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

describe('staff claim attention', () => {
  beforeEach(() => {
    mocks.authorize.mockReset().mockResolvedValue(authority);
    setPageCopy('en', { ...enCatalog, ...enTracking });
    mocks.getSession.mockReset().mockResolvedValue({
      user: {
        id: 'manager-1',
        role: 'branch_manager',
        tenantId: 'tenant-ks',
        branchId: 'branch-1',
      },
    });
    mocks.getClaims.mockReset().mockResolvedValue([]);
    mocks.countClaims.mockReset().mockResolvedValue(0);
  });

  it('preserves localized branch-manager queue copy without assigned-staff request progress', async () => {
    setPageCopy('sq', { ...sqCatalog, ...sqTracking });
    mocks.getClaims.mockResolvedValueOnce([queueClaim]);
    render(
      await StaffClaimsPage({
        params: Promise.resolve({ locale: 'sq' }),
        searchParams: Promise.resolve({}),
      })
    );

    expect(screen.getByTestId('page-title')).toHaveTextContent(/^Rastet$/);
    expect(screen.getByText('Anëtari')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Faza' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Përditësuar' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Radha' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Pa përgjegjës' })).toHaveValue('unassigned');
    expect(screen.getByRole('option', { name: 'Verifikim' })).toHaveValue('verification');
    expect(screen.getAllByText('Verifikim').length).toBeGreaterThan(0);
    expect(screen.queryByText('Verification')).not.toBeInTheDocument();
    const row = within(screen.getByTestId('staff-claims-row'));
    expect(row.getByTestId('case-phase-small')).toHaveTextContent('memberCase.phase.check');
    expect(row.queryByText('Verifikim')).not.toBeInTheDocument();
    expect(
      screen.queryAllByText(/Pa numër|Referenca e rastit|Nuk ka kompani të dhënë/)
    ).toHaveLength(0);
    expect(screen.getByTestId('staff-claim-assignment-state')).toHaveTextContent('Pa përgjegjës');
    const detailLink = screen.getByTestId('staff-claims-view');
    expect(detailLink).toHaveAttribute('href', '/staff/claims/claim-1');
    expect(detailLink).toHaveTextContent(/^Rast$/);
    expect(row.getAllByRole('link')).toEqual([detailLink]);
    expect(screen.queryByTestId('staff-action-cue')).not.toBeInTheDocument();
    expect(mocks.getClaims).toHaveBeenCalledExactlyOnceWith(
      expect.not.objectContaining({ queue: expect.anything() })
    );
    expect(screen.queryByTestId('staff-claim-next-actor')).not.toBeInTheDocument();
  });

  it.each(['en', 'sq', 'mk', 'sr', 'de'])(
    'groups assigned work and saved-date follow-ups in %s',
    async locale => {
      const [catalog, tracking] = catalogs[locale as keyof typeof catalogs];
      setPageCopy(locale, { ...catalog, ...tracking });
      mocks.getSession.mockResolvedValueOnce({
        user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-ks', branchId: 'branch-1' },
      });
      mocks.getClaims.mockResolvedValueOnce({
        claims: [
          { id: 'claim-member', title: 'Member wait', status: 'verification', staffId: 'staff-1' },
          { id: 'claim-staff', title: 'Staff review', status: 'verification', staffId: 'staff-1' },
          {
            id: 'claim-no-request',
            title: 'No request',
            status: 'verification',
            staffId: 'staff-1',
          },
        ] as StaffClaimsListItem[],
        page: 1,
        capped: false,
        assignedCap: null,
        oldestLate: null,
        nextDeadline: null,
        counts: { all: 3, office: 2, member: 1, late: 2 },
        attention: {
          'claim-member': { nextActor: 'member', overdueFollowUpDueAt: '2026-09-28T09:00:00.000Z' },
          'claim-staff': { nextActor: 'staff', overdueFollowUpDueAt: null },
          'claim-no-request': {
            nextActor: 'untracked',
            // 22:30 UTC is 00:30 the next day in Skopje (CEST): the pilot-time date, not UTC's.
            overdueFollowUpDueAt: '2026-09-27T22:30:00.000Z',
            overdueFollowUpSource: 'case_register',
          },
        },
      });
      render(
        await StaffClaimsPage({
          params: Promise.resolve({ locale }),
          searchParams: Promise.resolve({ assigned: 'mine' }),
        })
      );

      const queue = catalog['agent-claims'].claims.staff_queue;
      expect(screen.getByLabelText(queue.picture.search_label)).toHaveAttribute(
        'placeholder',
        queue.picture.search_placeholder
      );
      const cue = screen.getByTestId('staff-action-cue');
      expect(cue.querySelector('[data-slot="status-mark"]')).toHaveAttribute('aria-hidden', 'true');
      expect(cue).toHaveTextContent(queue.turn.staff);
      expect(screen.getByTestId('staff-claim-next-actor')).toHaveTextContent(
        queue.attention.next_actor.staff
      );
      expect(document.querySelectorAll('[data-slot="status"]')).toHaveLength(3);
      const copy = catalog['agent-claims'].claims.staff_queue.attention;
      expect(screen.getByTestId('staff-claims-group-staff')).toHaveTextContent(
        queue.picture.group.staff
      );
      expect(screen.getByTestId('staff-claims-group-member')).toHaveTextContent(
        queue.picture.group.member
      );
      expect(
        within(screen.getByTestId('staff-claims-group-staff').closest('tbody')!).getByText(
          'No request'
        )
      ).toBeInTheDocument();
      expect(
        screen
          .getAllByTestId('staff-claims-row')
          .map(row => row.querySelector('[data-testid="staff-claim-title"]')?.textContent)
      ).toEqual(['Staff review', 'No request', 'Member wait']);
      const [registerFollowUp, requestFollowUp] = screen.getAllByTestId(
        'staff-claim-overdue-follow-up'
      );
      expect(requestFollowUp).toHaveTextContent(copy.overdue_follow_up.split('{date}')[0]);
      expect(registerFollowUp).toHaveTextContent(
        copy.overdue_register_follow_up.split('{date}')[0]
      );
      expect(registerFollowUp).not.toHaveTextContent(copy.overdue_follow_up.split('{date}')[0]);
      expect(registerFollowUp).toHaveTextContent(
        formatPilotDateTime('2026-09-27T22:30:00.000Z', locale, '')
      );
      expect(registerFollowUp).toHaveTextContent('00:30');
      expect(mocks.getClaims).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          authority,
          assignment: 'mine',
          queue: expect.objectContaining({
            session: expect.objectContaining({ user: expect.objectContaining({ id: 'staff-1' }) }),
          }),
        })
      );
      expect(mocks.countClaims).not.toHaveBeenCalled();
    }
  );

  it('renders not found and reads nothing without an authorized session', async () => {
    mocks.authorize.mockResolvedValue(null);
    await expect(
      StaffClaimsPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow('notFound');
    expect(mocks.getClaims).not.toHaveBeenCalled();
    expect(mocks.countClaims).not.toHaveBeenCalled();
  });

  it('propagates an assigned-request read failure instead of showing an empty queue', async () => {
    mocks.getSession.mockResolvedValueOnce({
      user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-ks', branchId: 'branch-1' },
    });
    mocks.getClaims.mockRejectedValueOnce(new Error('request read failed'));
    await expect(
      StaffClaimsPage({
        params: Promise.resolve({ locale: 'en' }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow('request read failed');
  });
});
