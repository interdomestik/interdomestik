import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { useTranslations } from 'next-intl';
import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import { CaseRow } from '@/components/office/case-table';
import type { StatusTone } from '@interdomestik/ui';
import { Fragment } from 'react';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate, formatPilotDateTime } from '@/lib/utils/date';
import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';

type Translate = (key: string, values?: Record<string, string | number>) => string;

type Props = Readonly<{
  claim: StaffClaimsListItem;
  currentStaffId: string;
  heading: 'h2' | 'h3';
  locale: string;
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

/** What to do next, only where the reads know it: nothing is written about nothing. */
function NextStep({
  attention,
  followUp,
  deadlineOwner,
  unassigned,
  tClaims,
}: Readonly<{
  attention: AssignedClaimAttention | null;
  followUp: { text: string; date: string; id?: string } | null;
  deadlineOwner: string;
  unassigned: boolean;
  tClaims: Translate;
}>) {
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
        {tClaims(`staff_queue.attention.next_actor.${attention.nextActor}`)}
      </span>
    );
  }
  return unassigned ? tClaims('staff_queue.assign') : null;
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

/** Number, company and origin, only what is there. */
function caseDetail(claim: StaffClaimsListItem, tClaims: Translate) {
  const facts = [
    claim.claimNumber && (
      <span key="number" data-office-desktop="">
        <span className="sr-only">{tClaims('staff_queue.table.reference')} </span>
        <span data-testid="staff-claim-reference">{claim.claimNumber}</span>
      </span>
    ),
    claim.companyName && (
      <span key="company" data-office-desktop="">
        {claim.companyName}
      </span>
    ),
    claim.isDiasporaOrigin && (
      <span key="origin" data-office-desktop="" data-testid="staff-claim-origin-badge">
        {tClaims('staff_queue.origin_badge')}
      </span>
    ),
  ].filter(fact => typeof fact === 'object' && fact !== null);
  if (facts.length === 0) return null;
  return facts.map((fact, index) => (
    <Fragment key={fact.key}>
      {index > 0 && <span data-office-desktop=""> · </span>}
      {fact}
    </Fragment>
  ));
}

function getOverdueFollowUp(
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

function getTurnPill(turn: Turn | null, unassigned: boolean, t: Translate) {
  if (!turn) return null;
  return {
    tone: turn.tone,
    word: t(`staff_queue.turn.${turn.key}`),
    late: turn.key === 'late',
    desktopOnly: turn.key === 'member' || turn.key === 'staff',
    testId: unassigned
      ? 'staff-claim-assignment-state'
      : turn.key === 'staff'
        ? 'staff-action-cue'
        : undefined,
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

function StaffPhase({
  claim,
  unavailable,
}: Readonly<{ claim: StaffClaimsListItem; unavailable: string }>) {
  const phase = casePhaseFromStatus(claim.status);
  if (phase) return <CasePhase phase={phase} turn={null} size="small" officeList />;
  if (claim.status) return <ClaimStatusBadge status={claim.status} plain />;
  return <span>{claim.stageLabel || unavailable}</span>;
}

export function StaffClaimsRow({
  attention,
  claim,
  currentStaffId,
  heading: Heading,
  locale,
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
  return (
    <CaseRow
      testId="staff-claims-row"
      closed={claim.status === 'resolved' || claim.status === 'rejected'}
      pill={getTurnPill(turn, unassigned, tClaims)}
      turnDetail={
        mine && !memberTurn ? (
          <span data-office-phone="">
            {attention?.nextActor === 'staff' ? tClaims('staff_queue.turn.staff') : assignment}
          </span>
        ) : (
          <StaffAssignment claim={claim} mine={mine} memberTurn={memberTurn} label={assignment} />
        )
      }
      title={
        <StaffCaseTitle
          claim={claim}
          heading={Heading}
          href={caseHref}
          followUpId={followUp?.id}
          myAssignment={mine ? assignment : undefined}
        />
      }
      step={
        grouped ? (
          <NextStep
            attention={attention}
            followUp={followUp}
            deadlineOwner={`${tDetail('informationRequests.dueAt')} · ${tRole(
              attention?.overdueFollowUpSource === 'case_register' ? 'staff' : 'member'
            )}`}
            unassigned={unassigned}
            tClaims={tClaims}
          />
        ) : undefined
      }
      detail={caseDetail(claim, tClaims)}
      phase={<StaffPhase claim={claim} unavailable={unavailable} />}
      member={
        <>
          <span data-office-desktop={memberTurn ? undefined : ''}>
            {claim.memberName || unavailable}
          </span>
          {claim.memberNumber && (
            <small data-office-desktop="" data-testid="staff-claim-member-number">
              #{claim.memberNumber}
            </small>
          )}
        </>
      }
      updated={formatPilotDate(claim.updatedAt, locale, unavailable)}
    />
  );
}
