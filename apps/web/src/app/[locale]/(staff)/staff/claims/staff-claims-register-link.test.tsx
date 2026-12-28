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

function renderRow(source: 'case_register' | 'information_request' | null, id = claim.id) {
  const attention = {
    nextActor: 'staff',
    overdueFollowUpDueAt: '2026-12-10T08:00:00.000Z',
    overdueFollowUpSource: source,
  } as unknown as AssignedClaimAttention;
  return render(
    <table>
      <tbody>
        <StaffClaimsRow
          attention={attention}
          claim={{ ...claim, id }}
          currentStaffId="staff-1"
          heading="h2"
          locale="en"
          tClaims={(key: string) => key}
        />
      </tbody>
    </table>
  );
}

describe('staff queue case-register follow-up link', () => {
  it('links a case_register follow-up to the same case page without a hash', () => {
    renderRow('case_register');

    const signal = screen.getByTestId('staff-claim-overdue-follow-up');
    const marker = screen.getByTestId('staff-claim-register-follow-up');
    const link = screen.getByTestId('staff-claims-view');
    expect(signal).toContainElement(marker);
    // Outside the link, so the pill is not underlined as part of the case name.
    expect(link).not.toContainElement(signal);
    expect(link).toHaveAttribute('href', '/staff/claims/claim-1');
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(signal).toHaveTextContent('staff_queue.attention.overdue_register_follow_up');
    expect(link).toHaveAccessibleName('Water damage');
    expect(link).toHaveAccessibleDescription('staff_queue.attention.overdue_register_follow_up');
    expect(screen.getAllByRole('link')).toEqual([link]);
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

describe('staff queue case links for reserved-character ids', () => {
  it('opens the encoded case URL from both the title and the register follow-up', () => {
    renderRow('case_register', 'ref #2?');

    const title = screen.getByTestId('staff-claims-view');
    const register = screen.getByTestId('staff-claim-register-follow-up');
    // One link per row: the register follow-up describes it, and the row's target opens it.
    expect(screen.getAllByRole('link')).toEqual([title]);
    expect(title).toHaveAttribute('aria-describedby', register.id);
    expect(title).toHaveAttribute('href', '/staff/claims/ref%20%232%3F');
    expect(title).toHaveAttribute('data-prefetch', 'false');
    expect(title).toContainElement(screen.getByTestId('staff-claim-title'));
    expect(screen.getByRole('heading', { level: 2 })).toContainElement(title);
  });

  it.each(['.', '..', ''])('renders no link for the unaddressable id %j but keeps the row', id => {
    renderRow('case_register', id);

    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByTestId('staff-claims-view')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-claim-register-follow-up')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toContainElement(
      screen.getByTestId('staff-claim-title')
    );
    expect(screen.getByTestId('staff-claim-title')).toHaveTextContent('Water damage');
    expect(screen.getByTestId('staff-claim-overdue-follow-up')).toHaveTextContent(
      'staff_queue.attention.overdue_register_follow_up'
    );
    expect(screen.getByTestId('staff-claim-reference')).toHaveTextContent('C-1');
  });
});
