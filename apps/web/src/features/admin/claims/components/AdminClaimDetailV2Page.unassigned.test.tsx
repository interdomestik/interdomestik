import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AdminClaimDetailV2Page } from './AdminClaimDetailV2Page';

const { getOpsClaimDetail, nextActionsCard } = vi.hoisted(() => ({
  getOpsClaimDetail: vi.fn(),
  nextActionsCard: vi.fn(),
}));

vi.mock('@/features/admin/claims/server/getOpsClaimDetail', () => ({ getOpsClaimDetail }));
vi.mock('next-intl/server', () => ({ setRequestLocale: vi.fn() }));
vi.mock('@interdomestik/domain-claims/claims/inbound-upload', () => ({
  isInboundPilotCase: () => Promise.resolve(false),
}));
vi.mock('@/features/staff/claims/components/StaffClaimCaseRegister', () => ({
  caseRegister: () => Promise.resolve(null),
}));
vi.mock('./detail/ClaimDetailReadControls', () => ({
  ClaimStaffSearch: () => <div data-testid="staff-search" />,
  ClaimDetailPageLinks: () => null,
}));
vi.mock('@/features/admin/claims/components/detail/getNextActions', () => ({
  getNextActions: () => ({ primary: { type: 'assign' }, secondary: [] }),
}));
vi.mock('@/components/case-phase/CasePhase', () => ({
  CasePhase: ({ phase }: { phase: string }) => <span>{phase}</span>,
}));
vi.mock('@/features/admin/claims/components/ops/ClaimHeader', () => ({
  ClaimHeader: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/NextActionsCard', () => ({
  NextActionsCard: (props: unknown) => {
    nextActionsCard(props);
    return <div data-testid="next-actions-card" />;
  },
}));
vi.mock('@/features/claims/communication/claim-message-summary', () => ({
  ClaimMessageSummary: () => null,
}));
vi.mock('@/components/messaging/messaging-panel', () => ({ MessagingPanel: () => null }));
vi.mock('@/features/admin/claims/components/detail/ClaimOpsTimelineSection', () => ({
  ClaimOpsTimelineSection: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/ClaimDescriptionCard', () => ({
  ClaimDescriptionCard: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/ClaimantInfoCard', () => ({
  ClaimantInfoCard: () => null,
}));
vi.mock('@/features/admin/claims/components/ops/EvidencePanel', () => ({
  EvidencePanel: () => null,
}));

it('places the unassigned summary before the existing assignment controls', async () => {
  const staff = [{ id: 'staff-1', name: 'Sara Staff', email: 'sara@example.test' }];
  getOpsClaimDetail.mockResolvedValue({
    kind: 'ok',
    data: { id: 'claim-1', docs: [], status: 'submitted', isUnassigned: true },
    authorized: { session: { user: { id: 'actor-1', role: 'admin', name: 'Actor' } } },
    staffPage: { items: staff, nextCursor: 'staff-1' },
    documentsNextCursor: null,
  });

  render(await AdminClaimDetailV2Page({ id: 'claim-1', locale: 'en' }));

  const summary = screen.getByTestId('admin-unassigned-summary');
  expect(summary).toHaveTextContent('sent');
  expect(summary.nextElementSibling).toContainElement(screen.getByTestId('staff-search'));
  expect(summary.nextElementSibling).toContainElement(screen.getByTestId('next-actions-card'));
  expect(nextActionsCard).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ allStaff: staff, canAssign: true })
  );
});
