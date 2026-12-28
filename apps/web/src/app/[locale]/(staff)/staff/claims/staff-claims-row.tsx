import { ArrowRight, FileText } from 'lucide-react';
import {
  SECTION_DOCUMENTS,
  SECTION_REQUESTS,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import styles from './staff-queue-workspace.module.css';
import { useTranslations } from 'next-intl';
import { CaseRow } from '@/components/office/case-table';
import type { StatusTone } from '@interdomestik/ui';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate } from '@/lib/utils/date';
import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';

import {
  getOverdueFollowUp,
  StaffCaseNextStep,
  staffDeadlineSection,
} from './staff-case-next-step';
import { caseDetail, StaffPhase } from './staff-claims-row-facts';

type Translate = (key: string, values?: Record<string, string | number>) => string;

type Props = Readonly<{
  claim: StaffClaimsListItem;
  currentStaffId: string;
  heading: 'h2' | 'h3';
  locale: string;
  picture?: boolean;
  attention: AssignedClaimAttention | null;
  tClaims: Translate;
}>;

function getAssignmentStateLabel(claim: StaffClaimsListItem, currentStaffId: string, t: Translate) {
  if (claim.staffId == null) return t('staff_queue.assignment_state.unassigned');
  if (claim.staffId === currentStaffId) return t('staff_queue.assignment_state.assigned_to_you');
  const name = claim.assigneeName || claim.assigneeEmail;
  return name
    ? t('staff_queue.assignment_state.assigned_to_named', { name })
    : t('staff_queue.assignment_state.assigned');
}

type Turn = Readonly<{ tone: StatusTone; key: 'late' | 'staff' | 'member' | 'unassigned' }>;

/** The one mark of a row. With nothing tracked on a case that has an owner, there is none. */
function rowTurn(
  claim: StaffClaimsListItem,
  attention: AssignedClaimAttention | null
): Turn | null {
  if (attention?.overdueFollowUpDueAt) return { tone: 'attention', key: 'late' };
  if (attention?.nextActor === 'staff') return { tone: 'turn', key: 'staff' };
  if (attention?.nextActor === 'member') return { tone: 'waiting', key: 'member' };
  return claim.staffId == null ? { tone: 'waiting', key: 'unassigned' } : null;
}

function StaffCaseTitle({
  claim,
  heading: Heading,
  href,
  followUpId,
  myAssignment,
}: Readonly<{
  claim: StaffClaimsListItem;
  heading: 'h2' | 'h3';
  href: string | null;
  followUpId?: string;
  myAssignment?: string;
}>) {
  const titleText = (
    <span className="min-w-0" data-testid="staff-claim-title">
      {claim.title || claim.claimNumber || claim.id}
    </span>
  );
  return (
    <>
      <Heading>
        {href === null ? (
          titleText
        ) : (
          <Link
            href={href}
            prefetch={false}
            data-testid="staff-claims-view"
            aria-describedby={followUpId}
          >
            {titleText}
          </Link>
        )}
      </Heading>
      {myAssignment && (
        <span className="sr-only" data-testid="staff-claim-assignment-state">
          {myAssignment}
        </span>
      )}
    </>
  );
}

function getTurnPill(turn: Turn | null, unassigned: boolean, t: Translate) {
  if (!turn) return null;
  const turnTestId = () => {
    if (unassigned) return 'staff-claim-assignment-state';
    return turn.key === 'staff' ? 'staff-action-cue' : undefined;
  };
  return {
    tone: turn.tone,
    word: t(`staff_queue.turn.${turn.key}`),
    late: turn.key === 'late',
    desktopOnly: turn.key === 'member' || turn.key === 'staff',
    testId: turnTestId(),
  };
}

function StaffAssignment({
  claim,
  mine,
  memberTurn,
  label,
}: Readonly<{
  claim: StaffClaimsListItem;
  mine: boolean;
  memberTurn: boolean;
  label: string;
}>) {
  if (mine || claim.staffId == null) return null;
  return (
    <span
      data-office-desktop={memberTurn ? '' : undefined}
      data-testid="staff-claim-assignment-state"
    >
      {label}
    </span>
  );
}

export function StaffClaimsRow({
  attention,
  claim,
  currentStaffId,
  heading: Heading,
  locale,
  picture,
  tClaims,
}: Props) {
  const tRole = useTranslations('common.roles');
  const tDetail = useTranslations('claims');
  const unavailable = tClaims('staff_queue.table.unavailable');
  // Staff see their queue in groups with a next step; a branch manager reads one plain list.
  const grouped = Heading === 'h3' || attention != null;
  const unassigned = claim.staffId == null;
  const mine = claim.staffId === currentStaffId;
  const turn = rowTurn(claim, attention);
  // Staff claims has only the [id] child route; an id with no addressable URL gets no link.
  const caseSegment = toLinkPathSegment(claim.id);
  const caseHref = caseSegment === null ? null : `/staff/claims/${caseSegment}`;
  const followUp = getOverdueFollowUp(attention, caseSegment, locale, tClaims);
  const memberTurn = attention?.nextActor === 'member';
  const assignment = getAssignmentStateLabel(claim, currentStaffId, tClaims);
  const closed = claim.status === 'resolved' || claim.status === 'rejected';
  const memberName = claim.memberName || unavailable;
  const registerTask = attention?.task === 'register';
  const taskSection = nextTaskSection();
  const taskHref = picture && !closed && caseHref ? linkToTask(caseHref) : null;
  const taskLabel = nextTaskLabel();

  function nextTaskSection() {
    if (registerTask) return staffDeadlineSection(attention?.deadline?.source ?? 'case_register');
    if (memberTurn) return SECTION_REQUESTS;
    return attention?.nextActor === 'staff' ? SECTION_DOCUMENTS : null;
  }

  function linkToTask(href: string) {
    return taskSection ? `${href}#${taskSection}` : href;
  }

  function nextTaskLabel() {
    if (taskSection === SECTION_REQUESTS) return 'staff_queue.picture.open_request';
    return taskSection === SECTION_DOCUMENTS
      ? 'staff_queue.picture.open_documents'
      : 'staff_queue.picture.open_follow_up';
  }

  const assignmentDetail = () => {
    if (picture) {
      return (
        !mine && (
          <StaffAssignment claim={claim} mine={mine} memberTurn={memberTurn} label={assignment} />
        )
      );
    }
    if (mine && !memberTurn) {
      return (
        <span data-office-phone="">
          {attention?.nextActor === 'staff' ? tClaims('staff_queue.turn.staff') : assignment}
        </span>
      );
    }
    return <StaffAssignment claim={claim} mine={mine} memberTurn={memberTurn} label={assignment} />;
  };
  function renderPhase() {
    return picture ? (
      <div className={styles.rowFacts}>
        <span className={styles.phaseChip} data-testid="staff-claim-phase">
          <StaffPhase claim={claim} unavailable={unavailable} picture />
        </span>
        {claim.claimNumber && claim.title && (
          <small data-office-desktop="" data-testid="staff-claim-reference">
            {claim.claimNumber}
          </small>
        )}
        <small>{memberName}</small>
        {claim.isDiasporaOrigin && (
          <small data-office-desktop="" data-testid="staff-claim-origin-badge">
            {tClaims('staff_queue.origin_badge')}
          </small>
        )}
      </div>
    ) : (
      <StaffPhase claim={claim} unavailable={unavailable} />
    );
  }
  return (
    <CaseRow
      testId="staff-claims-row"
      closed={closed}
      cellTestIds={taskHref ? { action: 'staff-claims-task-link' } : undefined}
      action={
        taskHref ? (
          <Link
            className={styles.rowAction}
            href={taskHref}
            prefetch={false}
            data-testid="staff-claims-view"
            aria-describedby={followUp?.id}
          >
            <FileText aria-hidden="true" />
            <span>{tClaims(taskLabel)}</span>
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : undefined
      }
      pill={getTurnPill(turn, unassigned, tClaims)}
      turnDetail={assignmentDetail()}
      title={
        <StaffCaseTitle
          claim={claim}
          heading={Heading}
          href={taskHref ? null : caseHref}
          followUpId={followUp?.id}
          myAssignment={mine ? assignment : undefined}
        />
      }
      step={
        grouped ? (
          <StaffCaseNextStep
            attention={attention}
            followUp={followUp}
            picture={picture}
            locale={locale}
            deadlineOwner={`${tDetail('informationRequests.dueAt')} · ${tRole(
              attention?.overdueFollowUpSource === 'case_register' ? 'staff' : 'member'
            )}`}
            tClaims={tClaims}
          />
        ) : undefined
      }
      detail={picture ? undefined : caseDetail(claim, tClaims)}
      phase={renderPhase()}
      member={
        picture ? undefined : (
          <>
            <span data-office-desktop={memberTurn ? undefined : ''}>{memberName}</span>
            {claim.memberNumber && (
              <small data-office-desktop="" data-testid="staff-claim-member-number">
                #{claim.memberNumber}
              </small>
            )}
          </>
        )
      }
      updated={picture ? undefined : formatPilotDate(claim.updatedAt, locale, unavailable)}
    />
  );
}
