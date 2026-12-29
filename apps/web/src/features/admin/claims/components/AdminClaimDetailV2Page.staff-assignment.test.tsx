import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  lastCardProps,
  mocks,
  signIn,
  STAFF_READ,
} from './admin-claim-detail-assignment.test-support';
import { AdminClaimDetailV2Page } from './AdminClaimDetailV2Page';

async function renderPage() {
  render(await AdminClaimDetailV2Page({ id: 'claim-1', locale: 'en' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOpsClaimDetail.mockResolvedValue({ kind: 'not_found' });
});

describe('AdminClaimDetailV2Page staff assignment data', () => {
  it('fails into the route error boundary when an assigning admin cannot read staff', async () => {
    signIn('admin');
    mocks.getOpsClaimDetail.mockRejectedValueOnce(new Error('Failed to load assignable staff'));

    await expect(AdminClaimDetailV2Page({ id: 'claim-1', locale: 'en' })).rejects.toThrow(
      'Failed to load assignable staff'
    );
    expect(mocks.nextActionsCard).not.toHaveBeenCalled();
  });

  it('keeps a successful empty staff read as an empty assignable state', async () => {
    signIn('admin', null, []);

    await renderPage();

    expect(screen.getByTestId('next-actions-card')).toBeInTheDocument();
    expect(lastCardProps()).toMatchObject({ allStaff: [], canAssign: true });
    expect(screen.getByTestId('staff-search')).toBeInTheDocument();
    expect(mocks.getOpsClaimDetail).toHaveBeenCalledWith('claim-1', {});
  });

  it('places the unassigned summary before the existing assignment controls', async () => {
    signIn('admin', null, STAFF_READ, true);
    await renderPage();

    const summary = screen.getByTestId('admin-unassigned-summary');
    expect(summary).toHaveTextContent('sent');
    const search = screen.getByTestId('staff-search');
    expect(summary.nextElementSibling).toContainElement(search);
    expect(summary.nextElementSibling).toContainElement(screen.getByTestId('next-actions-card'));
    expect(lastCardProps()).toMatchObject({ allStaff: STAFF_READ, canAssign: true });
  });

  it('offers the eligible staff page and keeps the separately loaded assignee', async () => {
    signIn('admin');

    await renderPage();

    expect(lastCardProps().allStaff.map(member => member.id)).toEqual(['staff-1']);
    expect(lastCardProps().canAssign).toBe(true);
    expect(mocks.claimHeader).toHaveBeenLastCalledWith(
      expect.objectContaining({
        showAssignee: true,
        claim: expect.objectContaining({ ownerName: 'Assignee outside this page' }),
      })
    );
  });

  it.each(['tenant_admin', 'super_admin'])('lets %s assign', async role => {
    signIn(role);

    await renderPage();

    expect(lastCardProps().canAssign).toBe(true);
  });

  it('keeps branch managers read-only without failing when staff is unreadable', async () => {
    signIn('branch_manager', 'branch-1');

    await renderPage();

    expect(lastCardProps()).toMatchObject({ allStaff: [], canAssign: false });
    expect(screen.getByTestId('claim-message-summary')).toBeInTheDocument();
    expect(screen.queryByTestId('staff-search')).not.toBeInTheDocument();
  });
});

describe('AdminClaimDetailV2Page ops read-only forwarding', () => {
  it.each(['admin', 'tenant_admin', 'super_admin'])(
    'forwards an editable ops card to %s',
    async role => {
      signIn(role);

      await renderPage();

      expect(lastCardProps()).toMatchObject({ canAssign: true, readOnly: false });
    }
  );

  it('forwards an explicit read-only card to a branch manager', async () => {
    signIn('branch_manager', 'branch-1');

    await renderPage();

    expect(lastCardProps()).toMatchObject({ canAssign: false, readOnly: true });
    expect(mocks.evidencePanel).toHaveBeenCalledWith(
      expect.objectContaining({ viewerRole: 'branch_manager', readOnly: true })
    );
  });

  it('renders no card for a branch manager without a branch', async () => {
    await expect(AdminClaimDetailV2Page({ id: 'claim-1', locale: 'en' })).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(mocks.nextActionsCard).not.toHaveBeenCalled();
  });

  it.each(['staff', 'agent', 'member'])(
    'forwards a read-only card to a %s viewer admitted by visibility',
    async role => {
      signIn(role);

      await renderPage();

      expect(lastCardProps()).toMatchObject({ canAssign: false, readOnly: true });
    }
  );
});

describe('the office case register', () => {
  it.each(['admin', 'tenant_admin'])('opens the admitted case for %s', async role => {
    signIn(role);
    const search = { correspondencePage: '2', documentsAfter: 'doc-1', staffSearch: 'Alex' };
    render(await AdminClaimDetailV2Page({ id: 'claim-1', locale: 'en', search }));

    expect(screen.getByTestId('office-register')).toBeVisible();
    expect(mocks.caseRegister).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ user: expect.objectContaining({ role, tenantId: 'tenant-1' }) }),
      expect.any(Object),
      { id: 'claim-1', staffId: null },
      null,
      'en',
      { correspondencePage: 2, adminQuery: { documentsAfter: 'doc-1', staffSearch: 'Alex' } }
    );
  });

  it.each(['branch_manager', 'super_admin', 'staff', 'agent', 'member'])(
    'adds no office register to the shared case screen for %s',
    async role => {
      signIn(role);
      await renderPage();
      expect(mocks.caseRegister).not.toHaveBeenCalled();
      expect(screen.queryByTestId('office-register')).not.toBeInTheDocument();
    }
  );
});

describe('AdminClaimDetailV2Page timeline focus target', () => {
  it.each([
    ['admin', null],
    ['branch_manager', 'branch-1'],
  ] as const)('renders the review-blockers timeline target for %s', async (role, branchId) => {
    signIn(role, branchId);

    await renderPage();

    const timeline = document.getElementById('timeline-section');
    expect(timeline).not.toBeNull();
    expect(timeline).toHaveAttribute('tabindex', '-1');
    expect(document.querySelectorAll('#timeline-section')).toHaveLength(1);
  });
});

describe('AdminClaimDetailV2Page internal notes', () => {
  it.each(['admin', 'tenant_admin', 'super_admin'])(
    'offers %s the internal-note toggle',
    async role => {
      signIn(role);

      await renderPage();

      expect(mocks.messagingPanel).toHaveBeenLastCalledWith(
        expect.objectContaining({ allowInternal: true })
      );
    }
  );

  it.each(['global_support', 'staff', 'agent', 'member'])(
    'keeps %s on public messages only',
    async role => {
      signIn(role);

      await renderPage();

      expect(mocks.messagingPanel).toHaveBeenLastCalledWith(
        expect.objectContaining({ allowInternal: false })
      );
    }
  );

  it('renders no messaging panel for a branch manager', async () => {
    signIn('branch_manager', 'branch-1');

    await renderPage();

    expect(mocks.messagingPanel).not.toHaveBeenCalled();
  });
});
