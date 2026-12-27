import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus, type CasePhaseName } from '@/components/case-phase/case-phase';
import { getRequestNextAction } from '@/features/member/claims/components/information-request-next-action';
import { formatPilotDateTime } from '@/lib/utils/date';
import { Button } from '@interdomestik/ui';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Clock, FileText, Flag, Inbox, Send, UserPlus } from 'lucide-react';
import type { getTranslations } from 'next-intl/server';

export function StaffCaseOverview({
  staff,
  unassigned,
  status,
  assignee,
  requests,
  documentsEmpty,
  history,
  readOnlyLabel,
  locale,
  tClaims,
  tEvidence,
}: Readonly<{
  staff: boolean;
  unassigned: boolean;
  status: string;
  assignee: string | null;
  documentsEmpty: boolean;
  requests: readonly PublicInformationRequest[] | null;
  readOnlyLabel?: string;
  history: readonly { toStatus: string | null }[];
  locale: string;
  tClaims: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims'>>>;
  tEvidence: Awaited<ReturnType<typeof getTranslations<'claims'>>>;
}>) {
  const phase = casePhaseFromStatus(status);
  const occurred = new Set<CasePhaseName>();
  if (phase) occurred.add(phase);
  for (const entry of history) {
    const logged = casePhaseFromStatus(entry.toStatus);
    if (logged) occurred.add(logged);
  }
  const active = phase !== 'resolved' && phase !== 'rejected' && phase !== 'draft';
  const open = active ? (requests ?? []).filter(request => request.status === 'open') : [];
  const earliest = [...open].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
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
  const late = deadline && Date.parse(deadline.dueAt) < Date.now();
  let step;
  if (memberTurn && late) {
    step = { icon: Send, href: '#staff-claim-messages', label: tClaims('details.messages') };
  } else if (next) {
    step = {
      icon: Inbox,
      href: '#staff-claim-requests',
      label: memberTurn
        ? tClaims('staff_queue.attention.next_actor.member')
        : tEvidence(`informationRequests.nextAction.${next.action}`),
    };
  } else if (active && unassigned) {
    step = { icon: UserPlus, href: '#staff-case-assignment', label: tClaims('staff_queue.assign') };
  } else if (active && documentsEmpty) {
    step = {
      icon: FileText,
      href: '#staff-claim-documents',
      label: tEvidence('detail.documentsEmpty'),
    };
  } else if (!active && phase !== 'draft') {
    step = {
      icon: Flag,
      href: '#staff-status-history',
      label: tClaims('details.workspace.history'),
    };
  }
  return (
    <>
      {staff && step && (
        <div className="rounded-xl border border-s-4 border-s-primary bg-primary/10 p-3">
          <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal text-start">
            <a href={step.href}>
              <step.icon aria-hidden="true" />
              {step.label}
            </a>
          </Button>
        </div>
      )}
      {readOnlyLabel && (
        <p className="text-sm text-muted-foreground" data-testid="staff-claim-readonly-notice">
          {readOnlyLabel}
        </p>
      )}
      <CasePhase
        phase={phase}
        occurred={occurred}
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
