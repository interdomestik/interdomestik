import {
  and,
  claimStageHistory,
  claims,
  desc,
  eq,
  inArray,
  user,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { aliasedTable, sql, type SQL } from 'drizzle-orm';
import type { DiasporaOriginFilter } from '../claims/diaspora-origin-filter';
import { claimLifecycleStatusSql } from '../claims/lifecycle-read-sql';
import {
  readAssignedAttentionInputs,
  resolveAssignedAttentionReader,
} from './assigned-claim-attention';
import {
  deriveStaffQueuePage,
  matchingStaffQueueTasks,
  STAFF_QUEUE_LIMIT,
  type StaffQueueAttentionDates,
} from './derive-staff-queue-page';
import { buildValidDiasporaOriginNoteCondition } from './staff-claims-diaspora-origin-notes';
import {
  buildStaffClaimsListConditions,
  type StaffClaimsAssignmentFilter,
} from './staff-claims-list-filters';
import { mapStaffClaimsListRows, type StaffClaimsListItem } from './staff-claims-list-mapper';
import { resolveStaffClaimReader } from './reader-policy';
import {
  readStaffQueueCandidates,
  type StaffQueueOptions,
  type StaffQueuePage,
} from './staff-claims-queue-read';

export type { StaffClaimsAssignmentFilter, StaffClaimsListItem };

type StaffClaimsQueueFilters = {
  authority: TenantAuthority;
  assignment?: StaffClaimsAssignmentFilter;
  diasporaOrigin?: DiasporaOriginFilter;
  search?: string;
  status?: string;
};

// The list and its count build their scope here, so they cannot disagree on who may be counted.
function buildQueueScope(
  filters: StaffClaimsQueueFilters,
  tenantId: string,
  tx: TenantTransaction
) {
  const { authority, assignment = 'all', diasporaOrigin = 'all', search, status } = filters;
  const conditions = buildStaffClaimsListConditions({
    assignment,
    authority,
    diasporaOrigin,
    search,
    status,
    tx,
  });
  return withTenant(tenantId, claims.tenantId, and(...conditions));
}

/**
 * The size of the queue the authority grants under the same scope and filters as the list. Null
 * when the authority grants no staff claim reader; no query runs then.
 */
export async function countStaffClaims(filters: StaffClaimsQueueFilters): Promise<number | null> {
  const reader = resolveStaffClaimReader(filters.authority);
  if (!reader) return null;
  const { tenantId } = reader;

  const [row] = await withTenantAuthority(filters.authority, async tx => {
    const scopedWhere = buildQueueScope(filters, tenantId, tx);
    // db-access-guard: tenant-scoped -- reason: scopedWhere is consumed under RLS context
    return await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(claims)
      .leftJoin(user, eq(claims.userId, user.id))
      .where(scopedWhere);
  });
  return Number(row?.total ?? 0);
}

/**
 * The staff queue for the reader the authority grants. Null when the authority grants no staff
 * claim reader; no query runs then. Filters only narrow the reader's queue.
 */
type StaffClaimsListParams = StaffClaimsQueueFilters & {
  limit: number;
  offset?: number;
};

export function getStaffClaimsList(
  params: StaffClaimsListParams & { queue: StaffQueueOptions }
): Promise<StaffQueuePage | null>;
export function getStaffClaimsList(
  params: StaffClaimsListParams
): Promise<StaffClaimsListItem[] | null>;
export async function getStaffClaimsList(
  params: StaffClaimsListParams & { queue?: StaffQueueOptions }
): Promise<StaffClaimsListItem[] | StaffQueuePage | null> {
  const {
    authority,
    assignment = 'all',
    diasporaOrigin = 'all',
    limit,
    offset = 0,
    search,
    status,
  } = params;
  const reader = resolveStaffClaimReader(authority);
  if (!reader) return null;
  const { tenantId } = reader;
  const { queue } = params;
  if (queue) {
    if (reader.role !== 'staff') return null;
    return withTenantAuthority(authority, async tx => {
      const scopeFilters = { ...params, search: undefined };
      const attentionReader = resolveAssignedAttentionReader(queue.session, authority);
      const matchingTasks = matchingStaffQueueTasks(search, queue.taskLabels);
      const now = queue.now ?? new Date();
      const candidates = await readStaffQueueCandidates(
        tx,
        buildQueueScope(scopeFilters, tenantId, tx),
        search,
        reader.staffId,
        attentionReader?.staffId,
        matchingTasks
      );
      const datesByClaim = new Map<string, StaffQueueAttentionDates>();
      if (attentionReader) {
        const ownIds = candidates
          .slice(0, STAFF_QUEUE_LIMIT)
          .filter(claim => claim.staffId === attentionReader.staffId)
          .map(claim => claim.id);
        const { requests, followUps } = await readAssignedAttentionInputs(
          tx,
          attentionReader,
          queue.session,
          authority,
          ownIds,
          now
        );
        for (const request of requests) datesByClaim.set(request.claimId, { request });
        for (const { claimId, ...dates } of followUps) {
          datesByClaim.set(claimId, { ...datesByClaim.get(claimId), ...dates });
        }
      }
      const { pageIds, ...page } = deriveStaffQueuePage({
        candidates,
        datesByClaim,
        matchingTasks,
        staffId: reader.staffId,
        page: queue.page,
        view: queue.view,
        limit,
        now,
      });
      if (pageIds.length === 0) return { ...page, claims: [] };

      const rows = await selectStaffClaimsRows(
        tx,
        and(buildQueueScope(scopeFilters, tenantId, tx), inArray(claims.id, pageIds)),
        true
      );
      const byId = new Map(candidates.map(candidate => [candidate.id, candidate]));
      if (
        rows.length !== pageIds.length ||
        rows.some(row => {
          const candidate = byId.get(row.id);
          return (
            candidate?.id === undefined ||
            row.staffId !== candidate.staffId ||
            row.updatedAt?.getTime() !== candidate.updatedAt?.getTime()
          );
        })
      ) {
        throw new Error('Staff claim queue changed while reading its page');
      }
      const history = await readQueueOrigins(tx, tenantId, pageIds);
      return { ...page, claims: mapStaffClaimsListRows(rows, history) };
    });
  }

  const { rows, historyRows } = await withTenantAuthority(authority, async tx => {
    const scopedWhere = buildQueueScope(
      { authority, assignment, diasporaOrigin, search, status },
      tenantId,
      tx
    );
    const rows = await selectStaffClaimsRows(tx, scopedWhere).offset(offset).limit(limit);

    const historyRows = await readQueueOrigins(
      tx,
      tenantId,
      rows.map(row => row.id)
    );
    return { rows, historyRows };
  });

  return mapStaffClaimsListRows(rows, historyRows);
}

function selectStaffClaimsRows(
  tx: TenantTransaction,
  scopedWhere: SQL | undefined,
  scopeJoinedUsers = false
) {
  const assignee = aliasedTable(user, 'assignee');
  return tx
    .select({
      id: claims.id,
      claimNumber: claims.claimNumber,
      companyName: claims.companyName,
      title: claims.title,
      status: claimLifecycleStatusSql(),
      caseLifecycleState: claims.caseLifecycleState,
      recoveryLifecycleState: claims.recoveryLifecycleState,
      staffId: claims.staffId,
      assigneeName: assignee.name,
      assigneeEmail: assignee.email,
      updatedAt: claims.updatedAt,
      memberName: user.name,
      memberNumber: user.memberNumber,
    })
    .from(claims)
    .leftJoin(
      user,
      scopeJoinedUsers
        ? and(eq(claims.userId, user.id), eq(user.tenantId, claims.tenantId))
        : eq(claims.userId, user.id)
    )
    .leftJoin(
      assignee,
      scopeJoinedUsers
        ? and(eq(claims.staffId, assignee.id), eq(assignee.tenantId, claims.tenantId))
        : eq(claims.staffId, assignee.id)
    )
    .where(scopedWhere)
    .orderBy(desc(claims.updatedAt), desc(claims.id));
}

async function readQueueOrigins(tx: TenantTransaction, tenantId: string, claimIds: string[]) {
  if (claimIds.length === 0) return [];
  // db-access-guard: tenant-scoped -- reason: scoped by tenant + the page's claim ids under RLS context
  return await tx
    .selectDistinctOn([claimStageHistory.claimId], {
      claimId: claimStageHistory.claimId,
      note: claimStageHistory.note,
    })
    .from(claimStageHistory)
    .where(
      withTenant(
        tenantId,
        claimStageHistory.tenantId,
        and(
          inArray(claimStageHistory.claimId, claimIds),
          buildValidDiasporaOriginNoteCondition(claimStageHistory.note)
        )
      )
    )
    .orderBy(
      claimStageHistory.claimId,
      desc(claimStageHistory.createdAt),
      desc(claimStageHistory.id)
    );
}
