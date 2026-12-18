import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { StaffClaimsRow } from './staff-claims-row';

vi.mock('@/i18n/routing', () => ({
  Link: ({
    children,
    href,
    prefetch,
    ...props
  }: {
    children: ReactNode;
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/dashboard/claims/claim-status-badge', () => ({
  ClaimStatusBadge: () => null,
}));

const claim = {
  id: 'claim-1',
  title: 'Water damage',
  claimNumber: 'C-1',
  staffId: 'staff-1',
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
  status: 'submitted',
} as unknown as StaffClaimsListItem;

function renderRow(source: 'case_register' | 'information_request' | null) {
  const attention = {
    nextActor: 'staff',
    overdueFollowUpDueAt: '2026-12-10T08:00:00.000Z',
    overdueFollowUpSource: source,
  } as unknown as AssignedClaimAttention;
  return render(
    <ul>
      <StaffClaimsRow
        attention={attention}
        claim={claim}
        currentStaffId="staff-1"
        heading="h2"
        locale="en"
        tClaims={(key: string) => key}
      />
    </ul>
  );
}

describe('staff queue case-register follow-up link', () => {
  it('links a case_register follow-up to the same case page without a hash', () => {
    renderRow('case_register');

    const signal = screen.getByTestId('staff-claim-overdue-follow-up');
    const link = screen.getByTestId('staff-claim-register-follow-up');
    expect(signal).toContainElement(link);
    expect(link).toHaveAttribute('href', '/staff/claims/claim-1');
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(link).toHaveTextContent('staff_queue.attention.overdue_register_follow_up');
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('focus-visible:ring-2');
    // The title stays the row's only staff-claims-view link.
    expect(screen.getAllByTestId('staff-claims-view')).toHaveLength(1);
  });

  it.each(['information_request', null] as const)('keeps a %s follow-up as plain text', source => {
    renderRow(source);

    expect(screen.getByTestId('staff-claim-overdue-follow-up')).toHaveTextContent(
      'staff_queue.attention.overdue_follow_up'
    );
    expect(screen.queryByTestId('staff-claim-register-follow-up')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
