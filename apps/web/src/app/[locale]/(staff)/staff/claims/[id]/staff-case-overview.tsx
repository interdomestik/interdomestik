import { CasePhase } from '@/components/case-phase/CasePhase';
import { CASE_PHASES, casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { getRequestNextAction } from '@/features/member/claims/components/information-request-next-action';
import {
  SECTION_DOCUMENTS,
  SECTION_HISTORY,
  SECTION_MESSAGES,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import { formatPilotDateTime } from '@/lib/utils/date';
import { Button } from '@interdomestik/ui';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Clock, FileText, Flag, Gavel, Inbox, Send, UserPlus } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';

export function StaffCaseOverview({
  staff,
  isAssignedStaff,
  unassigned,
  status,
  statusLabel,
  memberName,
  assignee,
  requests,
  correspondenceLabel,
  readOnlyLabel,
  locale,
  tClaims,
  tEvidence,
}: Readonly<{
  staff: boolean;
  isAssignedStaff: boolean;
  unassigned: boolean;
  status: string;
  statusLabel: string;
  memberName: string;
  assignee: string | null;
  requests: readonly PublicInformationRequest[] | null;
  correspondenceLabel: string;
  readOnlyLabel?: string;
  locale: string;
  tClaims: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims'>>>;
  tEvidence: Awaited<ReturnType<typeof getTranslations<'claims'>>>;
}>) {
  const phase = casePhaseFromStatus(status);
  const active = phase !== 'resolved' && phase !== 'rejected' && phase !== 'draft';
  const open = active ? (requests ?? []).filter(request => request.status === 'open') : [];
  const earliest = open.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  const request =
    earliest.find(item => getRequestNextAction(item).actor === 'assignedStaff') ?? earliest[0];
  const next = request && getRequestNextAction(request);
  const memberTurn = next?.actor === 'member';
  const officeTurn =
    assignee ??
    (unassigned
      ? tClaims('staff_actions.assignment.unassigned')
      : tEvidence('informationRequests.nextActor.assignedStaff'));
  const turnLabel = memberTurn ? tEvidence('informationRequests.nextActor.member') : officeTurn;
  const deadline = earliest[0];
  const now = Date.now();
  const late = deadline && Date.parse(deadline.dueAt) < now;
  const lateMember = memberTurn && !!request && Date.parse(request.dueAt) < now;
  const historyLabel = tClaims('details.workspace.history');
  const openLabel = tClaims('actions.open');
  const requestLabel = tClaims('details.workspace.requests');
  const chip =
    memberTurn && !unassigned
      ? tClaims(lateMember ? 'staff_queue.turn.late' : 'staff_queue.turn.member')
      : active && phase
        ? tEvidence(`memberCase.phase.${CASE_PHASES[phase].label}`)
        : statusLabel;
  let step = {
    icon: Flag,
    target: 'claim-status-select',
    summary: tClaims('staff_actions.status_update.title'),
    action: tClaims(isAssignedStaff ? 'staff_actions.status_update.save' : 'actions.view_status'),
  };
  if (active && unassigned) {
    step = {
      icon: UserPlus,
      target: 'staff-case-assignment',
      summary: tClaims('staff_queue.assign'),
      action: tClaims('staff_actions.assignment.assign_claim'),
    };
  } else if (memberTurn) {
    step = {
      icon: lateMember ? Send : Inbox,
      target: lateMember ? SECTION_MESSAGES : SECTION_REQUESTS,
      summary: lateMember
        ? tClaims('details.send_message')
        : tClaims('staff_queue.attention.next_actor.member'),
      action: `${openLabel} ${lateMember ? tClaims('details.messages') : requestLabel}`,
    };
  } else if (request && next?.actor === 'assignedStaff') {
    const reviewDocuments = next.action === 'reviewEvidence' && isAssignedStaff;
    step = {
      icon: FileText,
      target: reviewDocuments ? SECTION_DOCUMENTS : SECTION_REQUESTS,
      summary: tEvidence(`informationRequests.nextAction.${next.action}`),
      action: `${openLabel} ${reviewDocuments ? tClaims('details.documents') : requestLabel}`,
    };
  } else if (phase === 'court') {
    step = {
      icon: Gavel,
      target: SECTION_PROCEDURE,
      summary: correspondenceLabel,
      action: `${openLabel} ${correspondenceLabel}`,
    };
  }
  return (
    <>
      {staff && phase !== 'draft' && (
        <div
          className="relative grid grid-cols-[minmax(0,1fr)] justify-items-start gap-3 rounded-[var(--radius-panel)] border border-primary/10 bg-primary/10 p-4 ps-6 before:absolute before:inset-y-3 before:start-2 before:w-1 before:rounded-full before:bg-primary"
          data-testid="staff-case-next-action"
        >
          {active && (
            <span data-slot="status" data-tone={lateMember && !unassigned ? 'attention' : 'turn'}>
              <step.icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0">{chip}</span>
            </span>
          )}
          <p className="text-lg font-semibold leading-snug">
            {active ? step.summary : tEvidence('memberCase.turn.closed')}
          </p>
          <p className="text-sm text-muted-foreground">
            {tClaims('details.staff_member.section_title')}: {memberName}
          </p>
          {active ? (
            <Button
              asChild
              className="h-auto min-h-11 max-w-full gap-2 whitespace-normal text-start"
            >
              <a href={`#${step.target}`} data-claim-row-jump>
                <step.icon aria-hidden="true" className="shrink-0" />
                <span className="min-w-0">{step.action}</span>
              </a>
            </Button>
          ) : (
            <a
              href={`#${SECTION_HISTORY}`}
              data-claim-row-jump
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
            >
              {historyLabel}
            </a>
          )}
        </div>
      )}
      {readOnlyLabel && (
        <p className="text-sm text-muted-foreground" data-testid="staff-claim-readonly-notice">
          {readOnlyLabel}
        </p>
      )}
      <CasePhase
        phase={phase}
        size="large"
        turn={active && (staff || next) ? (memberTurn ? 'you' : 'office') : null}
        turnLabel={staff || next ? turnLabel : undefined}
        details={
          deadline && (
            <p
              className="mt-3 flex flex-wrap items-center justify-center gap-x-2 border-t pt-3 text-sm"
              data-testid="staff-claim-deadline"
            >
              <Clock aria-hidden="true" className="size-4" />
              {late ? tClaims('staff_queue.turn.late') : tEvidence('informationRequests.dueAt')}
              <time dateTime={deadline.dueAt}>
                {formatPilotDateTime(deadline.dueAt, locale, '')}
              </time>
              <span>{tEvidence('informationRequests.nextActor.member')}</span>
            </p>
          )
        }
      />
    </>
  );
}
