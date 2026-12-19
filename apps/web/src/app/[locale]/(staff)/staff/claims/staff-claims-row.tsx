import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDate, formatPilotDateTime } from '@/lib/utils/date';
import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';

import styles from './staff-queue-workspace.module.css';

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
  const titleText = (
    <span className="min-w-0" data-testid="staff-claim-title">
      {claim.title || claim.claimNumber || claim.id}
    </span>
  );

  return (
    <li className={styles.row} data-testid="staff-claims-row">
      {attention && (
        <dl className={styles.turn} data-actor={attention.nextActor}>
          <dt>{tClaims('staff_queue.table.next_step')}</dt>
          <dd data-testid="staff-claim-next-actor">
            {attention.nextActor === 'staff' && (
              <span aria-hidden="true" className={styles.dot} data-testid="staff-action-cue" />
            )}
            {tClaims(`staff_queue.attention.next_actor.${attention.nextActor}`)}
          </dd>
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Heading className={styles.caseTitle}>
          {caseHref === null ? (
            titleText
          ) : (
            <Link
              className={styles.caseLink}
              href={caseHref}
              prefetch={false}
              data-testid="staff-claims-view"
            >
              {titleText}
            </Link>
          )}
        </Heading>
        {claim.isDiasporaOrigin && (
          <span
            className="max-w-full rounded-md border border-[hsl(var(--border-strong))] px-2 py-1 text-xs font-medium forced-colors:border-[CanvasText]"
            data-testid="staff-claim-origin-badge"
          >
            {tClaims('staff_queue.origin_badge')}
          </span>
        )}
      </div>

      <dl className={styles.reference}>
        <dt>{tClaims('staff_queue.table.reference')}</dt>
        <dd>
          <span data-testid="staff-claim-reference">
            {claim.claimNumber || tClaims('staff_queue.table.no_claim_number')}
          </span>
          <span className="block text-muted-foreground">
            {claim.companyName || tClaims('staff_queue.table.no_company')}
          </span>
        </dd>
      </dl>
      <dl className={styles.facts}>
        <div>
          <dt>{tClaims('staff_queue.table.status_stage')}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {claim.status ? (
              <ClaimStatusBadge status={claim.status} />
            ) : (
              <span>{claim.stageLabel || unavailable}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>{tClaims('staff_queue.table.assignment')}</dt>
          <dd data-testid="staff-claim-assignment-state">
            {getAssignmentStateLabel({
              assigneeId: claim.staffId,
              assigneeName: claim.assigneeName,
              assigneeEmail: claim.assigneeEmail,
              currentStaffId,
              t: tClaims,
            })}
          </dd>
        </div>
        <div>
          <dt>{tClaims('staff_queue.table.member')}</dt>
          <dd>
            <span className="block">{claim.memberName || unavailable}</span>
            <span className="block text-muted-foreground">
              {claim.memberNumber
                ? `#${claim.memberNumber}`
                : tClaims('staff_queue.table.no_member_number')}
            </span>
          </dd>
        </div>
        <div>
          <dt>{tClaims('staff_queue.table.updated')}</dt>
          <dd>{formatPilotDate(claim.updatedAt, locale, unavailable)}</dd>
        </div>
      </dl>

      {overdueDate && (
        <p
          className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950 forced-colors:border-[CanvasText]"
          data-testid="staff-claim-overdue-follow-up"
        >
          {registerFollowUp && caseHref !== null ? (
            // The register lives on the same authorized case page the title opens.
            <Link
              className="inline-flex min-h-11 max-w-full items-center rounded-md underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
              href={caseHref}
              prefetch={false}
              data-testid="staff-claim-register-follow-up"
            >
              {overdueText}
            </Link>
          ) : (
            overdueText
          )}
        </p>
      )}
    </li>
  );
}
