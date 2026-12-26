import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import styles from '@/components/office/case-table.module.css';
import { Status, TableCell, TableRow } from '@interdomestik/ui';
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

/** Whose step it is, and a follow-up date that has passed. Empty for rows without tracking. */
function TurnCell({
  attention,
  followUpId,
  overdueText,
  tClaims,
}: Readonly<{
  attention: AssignedClaimAttention | null;
  followUpId: string | undefined;
  overdueText: string | undefined | null;
  tClaims: Translate;
}>) {
  // With nothing tracked there is nobody whose turn it is: a sentence after the case, not a pill.
  const untracked = attention?.nextActor === 'untracked';
  const nextActor = attention && tClaims(`staff_queue.attention.next_actor.${attention.nextActor}`);
  return (
    <TableCell role="cell" className={untracked && !overdueText ? styles.step : styles.turn}>
      {attention && (
        <div data-testid="staff-claim-next-actor" data-actor={attention.nextActor}>
          {untracked ? (
            nextActor
          ) : (
            <Status
              tone={attention.nextActor === 'staff' ? 'turn' : 'waiting'}
              data-testid={attention.nextActor === 'staff' ? 'staff-action-cue' : undefined}
            >
              {nextActor}
            </Status>
          )}
        </div>
      )}
      {overdueText && (
        <span className="block" data-testid="staff-claim-overdue-follow-up">
          <Status tone="attention">
            <span
              id={followUpId}
              data-testid={followUpId ? 'staff-claim-register-follow-up' : undefined}
            >
              {overdueText}
            </span>
          </Status>
        </span>
      )}
    </TableCell>
  );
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
        <small>
          <span className="sr-only">{tClaims('staff_queue.table.reference')} </span>
          <span data-testid="staff-claim-reference">
            {claim.claimNumber || tClaims('staff_queue.table.no_claim_number')}
          </span>
        </small>
        <small>{claim.companyName || tClaims('staff_queue.table.no_company')}</small>
        {claim.isDiasporaOrigin && (
          <small data-testid="staff-claim-origin-badge">
            {tClaims('staff_queue.origin_badge')}
          </small>
        )}
      </TableCell>
      {(Heading === 'h3' || attention) && (
        <TurnCell
          attention={attention}
          followUpId={linkedFollowUp ? followUpId : undefined}
          overdueText={overdueText}
          tClaims={tClaims}
        />
      )}
      <TableCell
        role="cell"
        className={claim.staffId == null ? styles.turn : undefined}
        data-testid="staff-claim-assignment-state"
      >
        {claim.staffId == null ? <Status tone="waiting">{assignment}</Status> : assignment}
      </TableCell>
      <TableCell role="cell">
        {claim.status ? (
          <ClaimStatusBadge status={claim.status} marked />
        ) : (
          <span>{claim.stageLabel || unavailable}</span>
        )}
      </TableCell>
      <TableCell role="cell">
        {claim.memberName || unavailable}
        <small>
          {claim.memberNumber
            ? `#${claim.memberNumber}`
            : tClaims('staff_queue.table.no_member_number')}
        </small>
      </TableCell>
      <TableCell role="cell" className={styles.updated}>
        <span className={styles.label}>{tClaims('staff_queue.table.updated')} </span>
        {formatPilotDate(claim.updatedAt, locale, unavailable)}
      </TableCell>
    </TableRow>
  );
}
