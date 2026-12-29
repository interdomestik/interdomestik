import type { MemberCaseCounts, MemberCaseFilter } from '@/lib/api/member-case-filters';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
// v2.0.0-ops — Admin Claims lifecycle hardening
import type { ClaimStatus } from '@interdomestik/database/constants';
import { resolveClaimLifecycleReadProjection } from '@interdomestik/domain-claims';
import type {
  ClaimLifecycleStage,
  ClaimOwnerRole,
  ClaimsListV2Dto,
  ClaimsListV2Row,
  ClaimStatusFilter,
} from './types';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const STATUS_STAGE_MAP: Record<ClaimStatus, ClaimLifecycleStage> = {
  draft: 'draft',
  submitted: 'submitted',
  submitted_to_airline: 'negotiation',
  verification: 'verification',
  evaluation: 'evaluation',
  negotiation: 'negotiation',
  court: 'court',
  resolved: 'resolved',
  rejected: 'rejected',
};

const STATUS_OWNER_ROLE_MAP: Record<ClaimStatus, ClaimOwnerRole> = {
  draft: 'member',
  submitted: 'staff',
  submitted_to_airline: 'staff',
  verification: 'member',
  evaluation: 'staff',
  negotiation: 'staff',
  court: 'staff',
  resolved: 'system',
  rejected: 'system',
};

const STUCK_THRESHOLDS: Partial<Record<ClaimStatus, number>> = {
  submitted: 3,
  submitted_to_airline: 7,
  verification: 3,
  evaluation: 5,
  negotiation: 7,
  court: 10,
  draft: 7,
};

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function resolveStage(status: ClaimStatus): ClaimLifecycleStage {
  return STATUS_STAGE_MAP[status] ?? 'unknown';
}

function resolveOwnerRole(status: ClaimStatus): ClaimOwnerRole {
  return STATUS_OWNER_ROLE_MAP[status] ?? 'unknown';
}

function getDaysInStage(stageStart: Date | null): number {
  if (!stageStart) return 0;
  const diff = Date.now() - stageStart.getTime();
  return Math.max(0, Math.floor(diff / MS_PER_DAY));
}

function isStageStuck(status: ClaimStatus, daysInStage: number): boolean {
  const threshold = STUCK_THRESHOLDS[status];
  if (threshold === undefined) return false;
  return daysInStage >= threshold;
}

import { ClaimsQueryRow } from './queries';

export function mapClaimsToDto(
  rows: (ClaimsQueryRow & { requestedInformation?: string | null })[],
  facets: { active: number; draft: number; closed: number; total: number; matching?: number },
  {
    page,
    perPage,
    role,
    statusFilter,
    memberCounts,
    memberBucket,
  }: {
    page: number;
    perPage: number;
    role?: string;
    statusFilter?: NonNullable<ClaimStatusFilter>;
    memberCounts?: MemberCaseCounts;
    memberBucket?: MemberCaseFilter;
  }
): ClaimsListV2Dto & { memberCounts?: MemberCaseCounts } {
  const canViewOperations = isStaffOrHigher(role);
  const mappedRows: ClaimsListV2Row[] = rows.map(row => {
    const { claim, claimant, branch, staff, unreadCount } = row;

    const status = resolveClaimLifecycleReadProjection(claim).status;
    const statusLabelKey = `claims.status.${status}`;

    // Format Amount
    // "no '-' if amount exists; show blank only if truly null"
    // Drizzle decimal returns string usually.
    let formattedAmount = null;
    if (claim.claimAmount !== null && claim.claimAmount !== undefined) {
      // We do not format with currency symbol here, just raw formatted number string?
      // Prompt says: "amountCents | amount (use whichever app uses)"
      // "formatted (no - if exists)"
      // Let's pass the raw string from DB (it's decimal, so "500.00")
      formattedAmount = claim.claimAmount;
    }

    const stageStart = normalizeDate(claim.updatedAt ?? claim.assignedAt ?? claim.createdAt);
    const daysInCurrentStage = getDaysInStage(stageStart);
    const currentStage = resolveStage(status);
    const currentOwnerRole = resolveOwnerRole(status);
    const isStuck = isStageStuck(status, daysInCurrentStage);

    return {
      ...(row.requestedInformation !== undefined && {
        requestedInformation: row.requestedInformation,
      }),
      id: claim.id,
      claimNumber: claim.claimNumber,
      title: claim.title,
      status: status,
      statusLabelKey: statusLabelKey,
      currentStage,
      currentOwnerRole,
      isStuck,
      daysInCurrentStage,
      claimantName: claimant?.name || 'Unknown',
      claimantEmail: claimant?.email || '',
      branchId: canViewOperations ? branch?.id || null : null,
      branchCode: canViewOperations ? branch?.code || null : null,
      branchName: canViewOperations ? branch?.name || null : null,
      staffName: canViewOperations ? staff?.name || null : null,
      staffEmail: canViewOperations ? staff?.email || null : null,
      assignedAt: claim.assignedAt || null,
      amount: formattedAmount,
      currency: claim.currency || 'EUR',
      createdAt: claim.createdAt,
      updatedAt: claim.updatedAt,
      unreadCount: unreadCount || 0,
      category: claim.category,
    };
  });

  // Facets keep search and scope but drop the status filter, so the tabs show every bucket. The
  // listed population is the selected bucket when a status filter is active.
  const statusCount = () => {
    if (statusFilter) {
      return facets[statusFilter];
    }
    return facets.total;
  };
  const totalCount =
    facets.matching ??
    (memberCounts && memberBucket ? memberCounts[memberBucket] : Number(statusCount() || 0));

  return {
    rows: mappedRows,
    ...(memberCounts && { memberCounts }),
    totals: {
      active: Number(facets.active || 0),
      draft: Number(facets.draft || 0),
      closed: Number(facets.closed || 0),
    },
    pagination: {
      page,
      perPage,
      totalCount,
      totalPages: Math.ceil(totalCount / perPage),
    },
  };
}
