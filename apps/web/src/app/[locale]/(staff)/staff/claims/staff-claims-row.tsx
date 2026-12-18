import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import { Link } from '@/i18n/routing';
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
  const registerSource = attention?.overdueFollowUpSource === 'case_register';
  const overdueCopy = registerSource
    ? 'staff_queue.attention.overdue_register_follow_up'
    : 'staff_queue.attention.overdue_follow_up';
  const overdueText =
    overdueDate &&
    tClaims(overdueCopy, { date: formatPilotDateTime(overdueDate, locale, overdueDate) });

  return (
    <li className={styles.row} data-testid="staff-claims-row">
      {attention && (
        <dl className={styles.turn} data-actor={attention.nextActor}>
          <dt>{tClaims('staff_queue.table.next_step')}</dt>
          <dd data-testid="staff-claim-next-actor">
            {tClaims(`staff_queue.attention.next_actor.${attention.nextActor}`)}
          </dd>
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Heading className="min-w-0">
          <Link
            className="inline-flex min-h-11 min-w-11 max-w-full scroll-my-24 items-center gap-3 rounded-lg py-2 text-base font-semibold leading-snug underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
            href={`/staff/claims/${claim.id}`}
            prefetch={false}
            data-testid="staff-claims-view"
          >
            <span className="min-w-0" data-testid="staff-claim-title">
              {claim.title || claim.claimNumber || claim.id}
            </span>
          </Link>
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

      <dl className={styles.facts}>
        <div>
          <dt>{tClaims('staff_queue.table.reference')}</dt>
          <dd>
            <span className="block">
              {claim.claimNumber || tClaims('staff_queue.table.no_claim_number')}
            </span>
            <span className="block text-muted-foreground">
              {claim.companyName || tClaims('staff_queue.table.no_company')}
            </span>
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
          <dt>{tClaims('staff_queue.table.updated')}</dt>
          <dd>{formatPilotDate(claim.updatedAt, locale, unavailable)}</dd>
        </div>
      </dl>

      {overdueDate && (
        <p
          className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950 forced-colors:border-[CanvasText]"
          data-testid="staff-claim-overdue-follow-up"
        >
          {registerSource ? (
            // The register signal may come from the case follow-up date or from an unanswered
            // outbound contact on any register page, so it opens the whole register of this same
            // case rather than claiming to point at one entry.
            <Link
              className="inline-flex min-h-11 max-w-full items-center rounded-lg underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
              href={`/staff/claims/${encodeURIComponent(claim.id)}#staff-case-register`}
              prefetch={false}
              data-testid="staff-claim-register-follow-up-link"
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
