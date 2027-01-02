import { render, screen, within } from '@testing-library/react';
import { getTranslations } from 'next-intl/server';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import { openRequest, submittedRequest } from './page-workspace-request-fixture';
import { StaffCaseDocuments } from './staff-case-summary';
import styles from './staff-case-summary.module.css';
import { StaffCaseOverview } from './staff-case-overview';

type OverviewProps = ComponentProps<typeof StaffCaseOverview>;

vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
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
      attention={undefined}
      correspondenceLabel="Correspondence register"
      correspondenceOverdueLabel="Follow-up overdue"
      locale="en"
      tClaims={await getTranslations('agent-claims.claims')}
      tEvidence={await getTranslations('claims')}
      {...overrides}
    />
  );
  return within(
    screen.getByTestId(
      overrides.staff === false ? 'staff-case-readonly-action' : 'staff-case-next-action'
    )
  );
}

const waiting = {
  task: 'await',
  nextActor: 'member',
  deadline: { dueAt: '2099-01-01T12:00:00Z', source: 'member_request' },
  overdueFollowUpDueAt: null,
} as const;
const overdue = {
  ...waiting,
  task: 'contact',
  deadline: { ...waiting.deadline, dueAt: '2000-01-01T12:00:00Z' },
  overdueFollowUpDueAt: '2000-01-01T12:00:00Z',
} as const;

it.each<[Partial<OverviewProps>, string, string]>([
  [
    { unassigned: true, isAssignedStaff: false },
    '#staff-case-assignment',
    'staff_actions.assignment.assign_claim',
  ],
  [{ attention: waiting }, '#staff-claim-requests', 'details.picture.open_request'],
  [{ attention: overdue }, '#staff-claim-messages', 'details.picture.open_message'],
  [
    { attention: { task: 'review', nextActor: 'staff', overdueFollowUpDueAt: null } },
    '#staff-claim-documents',
    'staff_queue.picture.open_documents',
  ],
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
  expect(card.getByText('details.picture.closed')).toBeVisible();
  expect(card.queryByText('Resolved')).not.toBeInTheDocument();
  expect(card.getAllByRole('link')).toHaveLength(1);
  const history = card.getByRole('link', { name: 'details.workspace.history' });
  expect(history).toHaveAttribute('href', '#staff-status-history');
  expect(history).not.toHaveAttribute('data-slot', 'button');
  const phaseTrack = within(screen.getByTestId('case-phase-large')).getAllByRole('list')[0];
  const steps = within(phaseTrack).getAllByRole('listitem');
  for (const step of steps.slice(0, -1)) {
    expect(step).toHaveAttribute('data-mark', 'done');
    expect(step.querySelector('svg.lucide-check')).toBeNull();
  }
});

it.each<[Partial<OverviewProps>, string]>([
  [{ status: 'submitted' }, 'memberCase.phase.sent'],
  [{ status: 'submitted_to_airline' }, 'memberCase.phase.sent'],
  [{ attention: waiting }, 'details.picture.waiting'],
  [{ attention: overdue }, 'staff_queue.picture.late'],
  [{ unassigned: true, isAssignedStaff: false }, 'details.picture.unassigned'],
  [{ status: 'court' }, 'memberCase.phase.court'],
  [{ status: 'resolved' }, 'memberCase.phase.resolved'],
  [{ status: 'rejected', statusLabel: 'Rejected' }, 'Rejected'],
])('shows the given case state for %j', async (props, label) => {
  const card = await show(props);
  expect(card.getByTestId('staff-case-state')).toHaveTextContent(label);
});

it('shows no date when no deadline is recorded', async () => {
  await show();
  const deadline = screen.getByTestId('staff-claim-deadline');
  expect(deadline).toHaveTextContent('details.picture.no_deadline');
  expect(deadline.querySelector('time')).toBeNull();
});

it.each([
  [waiting, 'details.picture.valid', '01/01/2099'],
  [overdue, 'staff_queue.picture.late', '01/01/2000'],
] as const)('shows a recorded deadline and its status', async (attention, label, date) => {
  const card = await show({ attention });
  const overdueState = card.queryByText('staff_queue.picture.late');
  if (attention.overdueFollowUpDueAt) {
    expect(overdueState).toHaveAttribute('data-tone', 'late');
    expect(overdueState?.querySelector('svg.lucide-clock')).toHaveAttribute('aria-hidden', 'true');
  } else {
    expect(card.getByTestId('staff-case-state')).not.toHaveAttribute('data-tone');
  }
  const deadline = screen.getByTestId('staff-claim-deadline');
  expect(deadline).toHaveTextContent(label);
  expect(within(deadline).getByText(date)).toHaveAttribute('datetime', attention.deadline.dueAt);
});

it('does not offer a manager a task link', async () => {
  await show({ staff: false, isAssignedStaff: false, readOnlyLabel: 'Read only' });
  const managerCard = within(screen.getByTestId('staff-case-readonly-action'));
  expect(managerCard.getByText('Read only')).toBeVisible();
  expect(managerCard.queryByRole('link')).not.toBeInTheDocument();
  expect(managerCard.queryByRole('button')).not.toBeInTheDocument();
});

it('keeps phase and member information when attention fails', async () => {
  const card = await show({ attention: null });
  expect(card.getByText('details.picture.read_failed')).toBeVisible();
  expect(card.getByText(/Example Member/)).toBeVisible();
  expect(card.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.getByTestId('case-phase-large')).toBeVisible();
  expect(screen.getByTestId('staff-claim-deadline')).not.toHaveTextContent(
    'details.picture.no_deadline'
  );
});

it('keeps requested and reviewed evidence visible after the documents read fails', async () => {
  render(
    <StaffCaseDocuments
      requests={[openRequest, submittedRequest]}
      documents={null}
      t={await getTranslations('agent-claims.claims')}
    />
  );
  const summary = within(screen.getByTestId('staff-case-document-summary'));
  expect(summary.getByText('details.picture.missing')).toBeVisible();
  expect(summary.getByText('details.picture.review')).toBeVisible();
  expect(summary.getByRole('status')).toHaveTextContent('details.picture.read_failed');
});

it.each([
  ['correspondence', '#staff-claim-procedure', 'Follow-up overdue', 'Correspondence register'],
  [
    'case_register',
    '#staff-claim-case-basis',
    'staff_queue.picture.register_task',
    'details.picture.open_register',
  ],
  [
    'member_request',
    '#staff-claim-requests',
    'staff_queue.picture.register_task',
    'details.picture.open_register',
  ],
] as const)('names the overdue register action for %s', async (source, href, title, link) => {
  const card = await show({
    attention: { ...overdue, task: 'register', deadline: { ...overdue.deadline, source } },
  });

  expect(card.getByRole('heading', { name: title })).toBeVisible();
  expect(card.getByRole('link', { name: link })).toHaveAttribute('href', href);
});

it('shows the name already supplied for staff beside the turn', async () => {
  await show({ assignee: 'Example Handler' });

  const turn = within(screen.getByTestId('staff-case-turn'));
  expect(turn.getByText('staff_actions.assignment.current_assignee')).toBeVisible();
  expect(turn.getByText('Example Handler').parentElement).toHaveClass(styles.assignee);
});
