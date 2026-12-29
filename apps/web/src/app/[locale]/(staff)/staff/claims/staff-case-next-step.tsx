import {
  SECTION_CASE_BASIS,
  SECTION_DOCUMENTS,
  SECTION_MESSAGES,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import { formatPilotDateTime } from '@/lib/utils/date';
import type { AssignedClaimAttention, StaffClaimTask } from '@interdomestik/domain-claims';

type Translate = (key: string, values?: Record<string, string | number>) => string;

const TASK_KEYS = {
  register: 'staff_queue.picture.register_task',
  review: 'staff_queue.picture.review_evidence',
  await: 'staff_queue.picture.await_information',
  contact: 'staff_queue.picture.contact_member',
  assign: 'staff_queue.assign',
} satisfies Record<StaffClaimTask, string>;

const DEADLINE_SECTIONS = {
  case_register: SECTION_CASE_BASIS,
  correspondence: SECTION_PROCEDURE,
  member_request: SECTION_REQUESTS,
} as const;

export function staffDeadlineSection(source: keyof typeof DEADLINE_SECTIONS) {
  return DEADLINE_SECTIONS[source];
}

export function staffTaskLabels(t: Translate) {
  return {
    register: [t(TASK_KEYS.register), t('staff_queue.picture.open_follow_up')],
    review: [t(TASK_KEYS.review), t('staff_queue.picture.open_documents')],
    await: [t(TASK_KEYS.await), t('staff_queue.picture.open_request')],
    contact: [t(TASK_KEYS.contact), t('details.picture.open_message')],
    assign: [t(TASK_KEYS.assign)],
  };
}

export function staffQueueStepDestination(attention: AssignedClaimAttention) {
  if (attention.task === 'register') {
    return {
      id: staffDeadlineSection(attention.deadline?.source ?? 'case_register'),
      label: 'staff_queue.picture.open_follow_up',
    };
  }
  if (attention.task === 'contact') {
    return { id: SECTION_MESSAGES, label: 'details.picture.open_message' };
  }
  if (attention.task === 'await' || (!attention.task && attention.nextActor === 'member')) {
    return { id: SECTION_REQUESTS, label: 'staff_queue.picture.open_request' };
  }
  if (attention.task === 'review' || (!attention.task && attention.nextActor === 'staff')) {
    return { id: SECTION_DOCUMENTS, label: 'staff_queue.picture.open_documents' };
  }
  return null;
}

/** What to do next, only where the reads know it: nothing is written about nothing. */
export function StaffCaseNextStep({
  attention,
  followUp,
  picture = false,
  deadlineOwner,
  locale,
  tClaims,
}: Readonly<{
  attention: AssignedClaimAttention | null;
  followUp: { text: string; date: string; id?: string } | null;
  picture?: boolean;
  deadlineOwner: string;
  locale?: string;
  tClaims: Translate;
}>) {
  if (picture && attention && (attention.task || attention.deadline)) {
    return renderPictureStep(attention);
  }
  if (followUp && picture) return renderPictureFollowUp(followUp);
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
  return null;

  function renderPictureStep(knownAttention: AssignedClaimAttention) {
    const { task, deadline } = knownAttention;
    return (
      <span
        data-testid={followUp ? 'staff-claim-overdue-follow-up' : 'staff-claim-next-actor'}
        data-actor={knownAttention.nextActor}
      >
        {followUp && (
          <span
            id={followUp.id}
            className="sr-only"
            data-testid={followUp.id ? 'staff-claim-register-follow-up' : undefined}
          >
            {followUp.text}
          </span>
        )}
        <span className="block">{tClaims(TASK_KEYS[task ?? 'register'])}</span>
        {deadline && (
          <span className="block" data-testid="staff-claim-deadline">
            {tClaims(
              deadline.source === 'member_request'
                ? 'staff_queue.picture.member_deadline'
                : 'staff_queue.picture.office_deadline'
            )}{' '}
            <time dateTime={deadline.dueAt}>
              {formatPilotDateTime(deadline.dueAt, locale ?? 'en', deadline.dueAt)}
            </time>
          </span>
        )}
      </span>
    );
  }

  function renderPictureFollowUp(followUp: { text: string; date: string; id?: string }) {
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
