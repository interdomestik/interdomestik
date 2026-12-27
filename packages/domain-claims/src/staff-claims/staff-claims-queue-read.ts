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
  assignedCap: number | null;
  page: number;
  oldestLate: StaffQueueDeadline | null;
  nextDeadline: StaffQueueDeadline | null;
};

export function readStaffQueueCandidates(
  tx: TenantTransaction,
  scopedWhere: SQL,
  search: string | undefined,
  readerStaffId: string,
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

  // Keep potential task matches in the search window and check them when deriving the page.
  const assignedTaskCanMatch = matchingTasks.size > (matchingTasks.has('assign') ? 1 : 0);
  const assignmentPriority =
    sql<number>`case when ${eq(claims.staffId, readerStaffId)} then 0 else 1 end`.as(
      'assignment_priority'
    );
  const bounded = tx
    .select({
      id: claims.id,
      title: claims.title,
      claimNumber: claims.claimNumber,
      updatedAt: claims.updatedAt,
      staffId: claims.staffId,
      matchesText: (textMatch ? textMatch.mapWith(Boolean) : sql<boolean>`true`).as('matches_text'),
      assignmentPriority,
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
    .orderBy(assignmentPriority, desc(claims.updatedAt), desc(claims.id))
    .limit(STAFF_QUEUE_LIMIT + 1)
    .as('bounded_staff_queue');

  // Keep the overflow row last while restoring newest-first order before pagination.
  const newestFirst = [desc(bounded.updatedAt), desc(bounded.id)] as const;
  return tx
    .select({
      id: bounded.id,
      title: bounded.title,
      claimNumber: bounded.claimNumber,
      updatedAt: bounded.updatedAt,
      staffId: bounded.staffId,
      matchesText: bounded.matchesText,
    })
    .from(bounded)
    .orderBy(
      sql`row_number() over (order by ${bounded.assignmentPriority}, ${newestFirst[0]}, ${newestFirst[1]}) > ${STAFF_QUEUE_LIMIT}`,
      ...newestFirst
    );
}
