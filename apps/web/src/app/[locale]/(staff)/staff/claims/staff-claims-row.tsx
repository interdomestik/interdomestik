import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import styles from '@/components/office/case-table.module.css';
import { Status, type StatusTone, TableCell, TableRow } from '@interdomestik/ui';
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
  const overdueDate = attention?.overdueFollowUpDueAt;
  const registerFollowUp = attention?.overdueFollowUpSource === 'case_register';
  const overdueCopy = registerFollowUp
    ? 'staff_queue.attention.overdue_register_follow_up'
    : 'staff_queue.attention.overdue_follow_up';

  const overdueText =
    overdueDate &&
    tClaims(overdueCopy, { date: formatPilotDateTime(overdueDate, locale, overdueDate) });
  // Staff claims has only the [id] child route; an id with no addressable URL gets no link.
  const caseSegment = toLinkPathSegment(claim.id);
  const caseHref = caseSegment === null ? null : `/staff/claims/${caseSegment}`;
  const linkedFollowUp = registerFollowUp && caseHref && overdueText;
  // The register entry lives on the case page the row already opens: the link is described by it.
  const followUpId = `staff-follow-up-${caseSegment}`;
  const assignment = getAssignmentStateLabel({
    assigneeId: claim.staffId,
    assigneeName: claim.assigneeName,
    assigneeEmail: claim.assigneeEmail,
    currentStaffId,
    t: tClaims,
  });
  const titleText = (
    <span className="min-w-0" data-testid="staff-claim-title">
      {claim.title || claim.claimNumber || claim.id}
    </span>
  );

  return (
    <TableRow className={styles.case} role="row" data-testid="staff-claims-row">
      <TableCell role="cell" className={styles.title}>
        <Heading>
          {caseHref === null ? (
            titleText
          ) : (
            <Link
              href={caseHref}
              prefetch={false}
              data-testid="staff-claims-view"
              aria-describedby={linkedFollowUp ? followUpId : undefined}
            >
              {titleText}
            </Link>
          )}
        </Heading>
        {(claim.claimNumber || claim.companyName) && (
          <small>
            {claim.claimNumber && (
              <>
                <span className="sr-only">{tClaims('staff_queue.table.reference')} </span>
                <span data-testid="staff-claim-reference">{claim.claimNumber}</span>
              </>
            )}
            {claim.claimNumber && claim.companyName && ' · '}
            {claim.companyName}
          </small>
        )}
        {mine && (
          <span className="sr-only" data-testid="staff-claim-assignment-state">
            {assignment}
          </span>
        )}
        {claim.isDiasporaOrigin && (
          <small data-testid="staff-claim-origin-badge">
            {tClaims('staff_queue.origin_badge')}
          </small>
        )}
      </TableCell>
      {grouped && (
        <TableCell role="cell" className={styles.step}>
          <NextStep
            attention={attention}
            followUpId={linkedFollowUp ? followUpId : undefined}
            overdueText={overdueText}
            unassigned={unassigned}
            tClaims={tClaims}
          />
        </TableCell>
      )}
      <TableCell role="cell" className={styles.turn}>
        {turn && (
          <Status
            tone={turn.tone}
            data-testid={unassigned ? 'staff-claim-assignment-state' : cueTestId}
          >
            {tClaims(`staff_queue.turn.${turn.key}`)}
          </Status>
        )}
        {!mine && !unassigned && (
          <span data-testid="staff-claim-assignment-state">{assignment}</span>
        )}
      </TableCell>
      <TableCell role="cell">
        {claim.status ? (
          <ClaimStatusBadge status={claim.status} plain />
        ) : (
          <span>{claim.stageLabel || unavailable}</span>
        )}
      </TableCell>
      <TableCell role="cell">
        {claim.memberName || unavailable}
        {claim.memberNumber && <small>#{claim.memberNumber}</small>}
      </TableCell>
      <TableCell role="cell" className={styles.updated}>
        <span className={styles.label}>{tClaims('staff_queue.table.updated')} </span>
        {formatPilotDate(claim.updatedAt, locale, unavailable)}
      </TableCell>
    </TableRow>
  );
}
