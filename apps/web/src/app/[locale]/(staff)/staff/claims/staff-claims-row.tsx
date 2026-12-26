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

function getAssignmentStateLabel(
  args: Readonly<{
    assigneeId: string | null;
    assigneeName?: string | null;
    assigneeEmail?: string | null;
    currentStaffId: string;
    t: Translate;
  }>
): string {
  if (args.assigneeId == null) return args.t('staff_queue.assignment_state.unassigned');
  if (args.assigneeId === args.currentStaffId)
    return args.t('staff_queue.assignment_state.assigned_to_you');
  const assigneeLabel = args.assigneeName || args.assigneeEmail;
  return assigneeLabel
    ? args.t('staff_queue.assignment_state.assigned_to_named', { name: assigneeLabel })
    : args.t('staff_queue.assignment_state.assigned');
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
  followUpId,
  overdueText,
  unassigned,
  tClaims,
}: Readonly<{
  attention: AssignedClaimAttention | null;
  followUpId: string | undefined;
  overdueText: string | undefined | null;
  unassigned: boolean;
  tClaims: Translate;
}>) {
  if (overdueText) {
    return (
      <span data-testid="staff-claim-overdue-follow-up">
        <span
          id={followUpId}
          data-testid={followUpId ? 'staff-claim-register-follow-up' : undefined}
        >
          {overdueText}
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
  tClaims,
}: Readonly<{
  claim: StaffClaimsListItem;
  heading: 'h2' | 'h3';
  href: string | null;
  followUpId?: string;
  myAssignment?: string;
  tClaims: Translate;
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
      <Fragment key="number">
        <span className="sr-only">{tClaims('staff_queue.table.reference')} </span>
        <span data-testid="staff-claim-reference">{claim.claimNumber}</span>
      </Fragment>
    ),
    claim.companyName && <span key="company">{claim.companyName}</span>,
    claim.isDiasporaOrigin && (
      <span key="origin" data-testid="staff-claim-origin-badge">
        {tClaims('staff_queue.origin_badge')}
      </span>
    ),
  ].filter(fact => typeof fact === 'object' && fact !== null);
  if (facts.length === 0) return null;
  return facts.map((fact, index) => (
    <Fragment key={fact.key}>
      {index > 0 && ' · '}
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
  const text = tClaims(copy, { date: formatPilotDateTime(dueAt, locale, dueAt) });
  // The register entry lives on the case page the row already opens: the link is described by it.
  const id =
    isRegister && caseSegment !== null && text ? `staff-follow-up-${caseSegment}` : undefined;
  return { text, id };
}

export function StaffClaimsRow({
  attention,
  claim,
  currentStaffId,
  heading: Heading,
  locale,
  tClaims,
}: Props) {
  const unavailable = tClaims('staff_queue.table.unavailable');
  // Staff see their queue in groups with a next step; a branch manager reads one plain list.
  const grouped = Heading === 'h3' || attention != null;
  const unassigned = claim.staffId == null;
  const mine = claim.staffId === currentStaffId;
  const turn = rowTurn(claim, attention);
  const cueTestId = turn?.key === 'staff' ? 'staff-action-cue' : undefined;
  // Staff claims has only the [id] child route; an id with no addressable URL gets no link.
  const caseSegment = toLinkPathSegment(claim.id);
  const caseHref = caseSegment === null ? null : `/staff/claims/${caseSegment}`;
  const followUp = getOverdueFollowUp(attention, caseSegment, locale, tClaims);
  const assignment = getAssignmentStateLabel({
    assigneeId: claim.staffId,
    assigneeName: claim.assigneeName,
    assigneeEmail: claim.assigneeEmail,
    currentStaffId,
    t: tClaims,
  });
  return (
    <CaseRow
      testId="staff-claims-row"
      closed={claim.status === 'resolved' || claim.status === 'rejected'}
      pill={
        turn && {
          tone: turn.tone,
          word: tClaims(`staff_queue.turn.${turn.key}`),
          late: turn.key === 'late',
          testId: unassigned ? 'staff-claim-assignment-state' : cueTestId,
        }
      }
      turnDetail={
        !mine && !unassigned && <span data-testid="staff-claim-assignment-state">{assignment}</span>
      }
      title={
        <StaffCaseTitle
          claim={claim}
          heading={Heading}
          href={caseHref}
          followUpId={followUp?.id}
          myAssignment={mine ? assignment : undefined}
          tClaims={tClaims}
        />
      }
      step={
        grouped ? (
          <NextStep
            attention={attention}
            followUpId={followUp?.id}
            overdueText={followUp?.text}
            unassigned={unassigned}
            tClaims={tClaims}
          />
        ) : undefined
      }
      detail={caseDetail(claim, tClaims)}
      phase={
        claim.status ? (
          <ClaimStatusBadge status={claim.status} plain />
        ) : (
          <span>{claim.stageLabel || unavailable}</span>
        )
      }
      member={
        <>
          {claim.memberName || unavailable}
          {claim.memberNumber && <small>#{claim.memberNumber}</small>}
        </>
      }
      updated={formatPilotDate(claim.updatedAt, locale, unavailable)}
      updatedLabel={tClaims('staff_queue.table.updated')}
    />
  );
}
