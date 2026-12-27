import {
  and,
  claimInformationRequests,
  claims,
  desc,
  eq,
  ilike,
  isNull,
  or,
  sql,
  user,
  type TenantTransaction,
} from '@interdomestik/database';
import { exists, type SQL } from 'drizzle-orm';
import type { ClaimsSession } from '../claims/types';
import type {
  AssignedClaimAttention,
  StaffClaimDeadline,
  StaffClaimTask,
} from './assigned-claim-attention';
import { STAFF_QUEUE_LIMIT } from './derive-staff-queue-page';
import type { StaffClaimsListItem } from './staff-claims-list-mapper';

export type StaffQueueView = 'all' | 'office' | 'member' | 'late';

export type StaffQueueOptions = {
  session: ClaimsSession;
  page: number;
  view: StaffQueueView;
  taskLabels?: Partial<Record<StaffClaimTask, readonly string[]>>;
  now?: Date;
};

export type StaffQueueDeadline = Pick<StaffClaimsListItem, 'id' | 'title' | 'claimNumber'> &
  StaffClaimDeadline;

export type StaffQueuePage = {
  claims: StaffClaimsListItem[];
  attention: Record<string, AssignedClaimAttention>;
  counts: Record<StaffQueueView, number>;
  capped: boolean;
  page: number;
  oldestLate: StaffQueueDeadline | null;
  nextDeadline: StaffQueueDeadline | null;
};

export function readStaffQueueCandidates(
  tx: TenantTransaction,
  scopedWhere: SQL,
  search: string | undefined,
  attentionStaffId: string | undefined,
  matchingTasks: ReadonlySet<string>
) {
  const term = search?.trim();
  const pattern = `%${term ?? ''}%`;
  const requestMatch =
    term && attentionStaffId
      ? and(
          eq(claims.staffId, attentionStaffId),
          exists(
            tx
              .select({ id: claimInformationRequests.id })
              .from(claimInformationRequests)
              .where(
                and(
                  eq(claimInformationRequests.tenantId, claims.tenantId),
                  eq(claimInformationRequests.claimId, claims.id),
                  eq(claimInformationRequests.status, 'open'),
                  ilike(claimInformationRequests.requestedInformation, pattern)
                )
              )
          )
        )
      : undefined;
  const textMatch = term
    ? or(
        ilike(claims.title, pattern),
        ilike(claims.companyName, pattern),
        ilike(claims.claimNumber, pattern),
        ilike(user.name, pattern),
        ilike(user.memberNumber, pattern),
        requestMatch
      )
    : undefined;

  // Translated tasks are derived from attention after this read. Keep only the potential
  // task matches in the search window, then check the actual task when deriving the page.
  const assignedTaskCanMatch = matchingTasks.size > (matchingTasks.has('assign') ? 1 : 0);
  return tx
    .select({
      id: claims.id,
      title: claims.title,
      claimNumber: claims.claimNumber,
      updatedAt: claims.updatedAt,
      staffId: claims.staffId,
      matchesText: textMatch ? textMatch.mapWith(Boolean) : sql<boolean>`true`,
    })
    .from(claims)
    .leftJoin(user, and(eq(user.id, claims.userId), eq(user.tenantId, claims.tenantId)))
    .where(
      and(
        scopedWhere,
        or(
          textMatch,
          attentionStaffId && assignedTaskCanMatch
            ? eq(claims.staffId, attentionStaffId)
            : undefined,
          matchingTasks.has('assign') ? isNull(claims.staffId) : undefined
        )
      )
    )
    .orderBy(desc(claims.updatedAt), desc(claims.id))
    .limit(STAFF_QUEUE_LIMIT + 1);
}
