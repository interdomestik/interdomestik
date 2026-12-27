import { formatPilotDateTime } from '@/lib/utils/date';
import type { AssignedClaimAttention } from '@interdomestik/domain-claims';

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** What to do next, only where the reads know it: nothing is written about nothing. */
export function StaffCaseNextStep({
  attention,
  followUp,
  picture = false,
  deadlineOwner,
  unassigned,
  tClaims,
}: Readonly<{
  attention: AssignedClaimAttention | null;
  followUp: { text: string; date: string; id?: string } | null;
  picture?: boolean;
  deadlineOwner: string;
  unassigned: boolean;
  tClaims: Translate;
}>) {
  if (followUp && picture) {
    const register = attention?.overdueFollowUpSource === 'case_register';
    return (
      <span data-testid="staff-claim-overdue-follow-up">
        <span
          id={followUp.id}
          className="sr-only"
          data-testid={followUp.id ? 'staff-claim-register-follow-up' : undefined}
        >
          {followUp.text}
        </span>
        <span className="block">
          {tClaims(
            register ? 'staff_queue.picture.register_task' : 'staff_queue.picture.contact_member'
          )}
        </span>
        <span className="block" data-testid="staff-claim-deadline">
          {tClaims(
            register ? 'staff_queue.picture.office_deadline' : 'staff_queue.picture.member_deadline'
          )}{' '}
          <time dateTime={attention?.overdueFollowUpDueAt ?? undefined}>{followUp.date}</time>
        </span>
      </span>
    );
  }
  if (followUp) {
    return (
      <span data-testid="staff-claim-overdue-follow-up">
        <span
          id={followUp.id}
          data-office-desktop=""
          data-testid={followUp.id ? 'staff-claim-register-follow-up' : undefined}
        >
          {followUp.text}
        </span>
        {attention?.nextActor === 'member' && !attention.overdueFollowUpSource && (
          <span className="block" data-office-phone="">
            {tClaims('informationRequest.requestedInformation')}
          </span>
        )}
        {attention?.nextActor === 'staff' && (
          <span className="block" data-office-phone="">
            {tClaims('staff_queue.attention.next_actor.staff')}
          </span>
        )}
        <span className="block mt-1" data-office-phone="" data-testid="staff-claim-deadline">
          {deadlineOwner} · {followUp.date}
        </span>
      </span>
    );
  }
  if (attention && attention.nextActor !== 'untracked') {
    return (
      <span data-testid="staff-claim-next-actor" data-actor={attention.nextActor}>
        {picture ? (
          <>
            <span className="sr-only">
              {tClaims(`staff_queue.attention.next_actor.${attention.nextActor}`)}
            </span>
            <span aria-hidden="true">
              {tClaims(
                attention.nextActor === 'staff'
                  ? 'staff_queue.picture.review_evidence'
                  : 'staff_queue.picture.await_information'
              )}
            </span>
          </>
        ) : (
          tClaims(`staff_queue.attention.next_actor.${attention.nextActor}`)
        )}
      </span>
    );
  }
  return unassigned ? tClaims('staff_queue.assign') : null;
}

export function getOverdueFollowUp(
  attention: AssignedClaimAttention | null,
  caseSegment: string | null,
  locale: string,
  tClaims: Translate
) {
  const dueAt = attention?.overdueFollowUpDueAt;
  if (!dueAt) return null;

  const isRegister = attention?.overdueFollowUpSource === 'case_register';
  const copy = isRegister
    ? 'staff_queue.attention.overdue_register_follow_up'
    : 'staff_queue.attention.overdue_follow_up';
  const date = formatPilotDateTime(dueAt, locale, dueAt);
  const text = tClaims(copy, { date });
  // The register entry lives on the case page the row already opens: the link is described by it.
  const id =
    isRegister && caseSegment !== null && text ? `staff-follow-up-${caseSegment}` : undefined;
  return { text, date, id };
}
