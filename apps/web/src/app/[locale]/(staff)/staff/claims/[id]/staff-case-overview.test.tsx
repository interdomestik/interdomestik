import { render, screen, within } from '@testing-library/react';
import { getTranslations } from 'next-intl/server';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import { openRequest, submittedRequest } from './page-workspace-request-fixture';
import { StaffCaseOverview } from './staff-case-overview';

type OverviewProps = ComponentProps<typeof StaffCaseOverview>;

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
}));

async function show(overrides: Partial<OverviewProps> = {}) {
  render(
    <StaffCaseOverview
      staff
      isAssignedStaff
      unassigned={false}
      status="verification"
      statusLabel="Verification"
      memberName="Example Member"
      assignee="Example Handler"
      requests={[]}
      correspondenceLabel="Correspondence register"
      locale="en"
      tClaims={await getTranslations('agent-claims.claims')}
      tEvidence={await getTranslations('claims')}
      {...overrides}
    />
  );
  return within(screen.getByTestId('staff-case-next-action'));
}

it.each<[Partial<OverviewProps>, string, string]>([
  [
    { unassigned: true, isAssignedStaff: false, requests: [submittedRequest] },
    '#staff-case-assignment',
    'staff_actions.assignment.assign_claim',
  ],
  [
    { requests: [{ ...openRequest, dueAt: '2099-01-01T12:00:00Z' }] },
    '#staff-claim-requests',
    'actions.open details.workspace.requests',
  ],
  [
    { requests: [{ ...openRequest, dueAt: '2000-01-01T12:00:00Z' }] },
    '#staff-claim-messages',
    'actions.open details.messages',
  ],
  [{ requests: [submittedRequest] }, '#staff-claim-documents', 'actions.open details.documents'],
  [{ status: 'court' }, '#staff-claim-procedure', 'actions.open Correspondence register'],
  [{}, '#claim-status-select', 'staff_actions.status_update.save'],
])('offers one action for %j', async (props, href, name) => {
  const card = await show(props);
  expect(card.getByText(/Example Member/)).toBeVisible();
  expect(card.getAllByRole('link')).toHaveLength(1);
  expect(card.getByRole('link', { name })).toHaveAttribute('href', href);
});

it('offers a quiet history link and retains phase icons with no verified transitions', async () => {
  const card = await show({ status: 'resolved', statusLabel: 'Resolved' });
  expect(card.getByText('memberCase.turn.closed')).toBeVisible();
  expect(card.queryByText('Resolved')).not.toBeInTheDocument();
  expect(card.getAllByRole('link')).toHaveLength(1);
  const history = card.getByRole('link', { name: 'details.workspace.history' });
  expect(history).toHaveAttribute('href', '#staff-status-history');
  expect(history).not.toHaveAttribute('data-slot', 'button');
  const steps = within(screen.getByTestId('case-phase-large')).getAllByRole('listitem');
  for (const step of steps.slice(0, -1)) {
    expect(step).toHaveAttribute('data-mark', 'done');
    expect(step.querySelector('svg.lucide-check')).toBeNull();
  }
});

it.each([
  ['submitted', [], 'memberCase.phase.sent'],
  ['submitted_to_airline', [], 'memberCase.phase.sent'],
  ['verification', [{ ...openRequest, dueAt: '2099-01-01T12:00:00Z' }], 'staff_queue.turn.member'],
] as const)('shows the phase or member turn for %s', async (status, requests, label) => {
  const card = await show({ status, requests });
  expect(card.getByText(label)).toBeVisible();
});
