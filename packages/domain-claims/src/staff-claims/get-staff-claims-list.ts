import {
  and,
  claimStageHistory,
  claims,
  desc,
  eq,
  ilike,
  inArray,
  user,
  type TenantTransaction,
} from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { aliasedTable, or, sql } from 'drizzle-orm';
import type { DiasporaOriginFilter } from '../claims/diaspora-origin-filter';
import { claimLifecycleStatusSql } from '../claims/lifecycle-read-sql';
import { resolveRegisterQueueActor } from '../claims/case-register-access';
import { buildValidDiasporaOriginNoteCondition } from './staff-claims-diaspora-origin-notes';
import {
  buildStaffClaimsListConditions,
  type StaffClaimsAssignmentFilter,
} from './staff-claims-list-filters';
import { mapStaffClaimsListRows, type StaffClaimsListItem } from './staff-claims-list-mapper';
import { resolveStaffClaimReader } from './reader-policy';
import {
  mapStaffQueuePage,
  staffQueueStatement,
  type StaffQueueReadRow,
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
  if (params.queue) {
    if (reader.role !== 'staff') return null;
    const { queue } = params;
    const actor = queue.session.user;
    const attentionAdmitted =
      actor.role === reader.role &&
      actor.id === reader.staffId &&
      (actor.branchId?.trim() || null) === reader.branchId;
    return withTenantAuthority(authority, async tx => {
      const pattern = `%${search?.trim() ?? ''}%`;
      const textMatches = tx
        .select({ match: sql`1` })
        .from(claims)
        .leftJoin(user, eq(claims.userId, user.id))
        .where(
          and(
            eq(claims.tenantId, sql`classified.tenant_id`),
            eq(claims.id, sql`classified.id`),
            or(
              ilike(claims.title, pattern),
              ilike(claims.companyName, pattern),
              ilike(claims.claimNumber, pattern),
              ilike(user.name, pattern),
              ilike(user.memberNumber, pattern)
            )
          )
        );
      const scope = tx
        .select({
          tenantId: claims.tenantId,
          id: claims.id,
          staffId: sql`${claims.staffId}`.as('staff_id'),
          updatedAt: sql`${claims.updatedAt}`.as('updated_at'),
          claimNumber: claims.claimNumber,
          title: claims.title,
        })
        .from(claims)
        .leftJoin(user, eq(claims.userId, user.id))
        .where(buildQueueScope({ ...params, search: undefined }, tenantId, tx));
      const result = await tx.execute<StaffQueueReadRow>(
        staffQueueStatement({
          scope,
          textMatches,
          attentionStaffId: attentionAdmitted ? reader.staffId : null,
          registerAdmitted: Boolean(resolveRegisterQueueActor(queue.session, authority)),
          queue,
          limit,
          search,
        })
      );
      const { rows, ...page } = mapStaffQueuePage(result);
      const history = await readQueueOrigins(
        tx,
        tenantId,
        rows.map(row => row.id)
      );
      return { ...page, claims: mapStaffClaimsListRows(rows, history) };
    });
  }
  const assignee = aliasedTable(user, 'assignee');

  const { rows, historyRows } = await withTenantAuthority(authority, async tx => {
    const scopedWhere = buildQueueScope(
      { authority, assignment, diasporaOrigin, search, status },
      tenantId,
      tx
    );
    // db-access-guard: tenant-scoped -- reason: scopedWhere is consumed under RLS context
    const rows = await tx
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
      .leftJoin(user, eq(claims.userId, user.id))
      .leftJoin(assignee, eq(claims.staffId, assignee.id))
      .where(scopedWhere)
      .orderBy(desc(claims.updatedAt), desc(claims.id))
      .offset(offset)
      .limit(limit);

    const historyRows = await readQueueOrigins(
      tx,
      tenantId,
      rows.map(row => row.id)
    );
    return { rows, historyRows };
  });

  return mapStaffClaimsListRows(rows, historyRows);
}

async function readQueueOrigins(tx: TenantTransaction, tenantId: string, claimIds: string[]) {
  if (claimIds.length === 0) return [];
  // db-access-guard: tenant-scoped -- reason: scoped by tenant + the page's claim ids under RLS context
  return tx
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
