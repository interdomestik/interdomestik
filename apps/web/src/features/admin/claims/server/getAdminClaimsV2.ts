import { withTenantContext } from '@interdomestik/database';
import {
  buildDiasporaOriginClaimIdsSubquery,
  parseDiasporaOriginFromPublicNote,
} from '@interdomestik/domain-claims';
import {
  claimLifecycleStatusIn,
  claimLifecycleStatusSql,
  LIFECYCLE_ACTIVE_STATUSES,
  LIFECYCLE_CLOSED_STATUSES,
  LIFECYCLE_DRAFT_STATUSES,
} from '@interdomestik/domain-claims/claims/lifecycle-read-sql';
import { branches, claimStageHistory, claims, user } from '@interdomestik/database/schema';
import * as Sentry from '@sentry/nextjs';
import { aliasedTable, and, count, desc, eq, ilike, inArray, isNull, or, SQL } from 'drizzle-orm';

import { mapClaimsToOperationalRows, type RawClaimRow } from '../mappers';
import {
  LIFECYCLE_STAGE_STATUSES,
  type AdminClaimsV2Filters,
  type AdminClaimsV2Response,
  type LifecycleStage,
} from '../types';
import { adminClaimsBranchCondition, type ClaimsVisibilityContext } from './claimVisibility';
import { readAdminClaimStats } from './getAdminClaimStats';

const LIFECYCLE_STATUS_MAP: Record<LifecycleStage, string[]> = LIFECYCLE_STAGE_STATUSES;
// The page's status tabs, with the sets the other claim lists use for the same names.
const STATUS_TAB_STATUSES = new Map<string, typeof LIFECYCLE_ACTIVE_STATUSES>([
  ['active', LIFECYCLE_ACTIVE_STATUSES],
  ['draft', LIFECYCLE_DRAFT_STATUSES],
  ['closed', LIFECYCLE_CLOSED_STATUSES],
]);

/**
 * Status tab and assignment button of the list. They only add conditions, so they narrow the
 * caller's scope; "me" is the session user and an unknown value narrows nothing.
 */
function listControlConditions(filters: AdminClaimsV2Filters, userId: string): SQL[] {
  const conditions: SQL[] = [];
  const tabStatuses = STATUS_TAB_STATUSES.get(filters.status ?? '');
  if (tabStatuses) {
    conditions.push(claimLifecycleStatusIn(tabStatuses));
  }
  if (filters.assigned === 'unassigned') {
    conditions.push(isNull(claims.staffId));
  } else if (filters.assigned === 'me') {
    conditions.push(eq(claims.staffId, userId));
  }
  return conditions;
}

function buildConditions(context: ClaimsVisibilityContext, filters: AdminClaimsV2Filters): SQL[] {
  const { tenantId, role, branchId, userId } = context;
  const conditions: SQL[] = [eq(claims.tenantId, tenantId)];

  const branchCondition = adminClaimsBranchCondition(context);
  if (branchCondition) {
    conditions.push(branchCondition);
  } else if (role === 'staff') {
    if (branchId) {
      conditions.push(or(eq(claims.branchId, branchId), eq(claims.staffId, userId))!);
    } else {
      conditions.push(eq(claims.staffId, userId));
    }
  }
  const lifecycleStage =
    typeof filters.lifecycleStage === 'string' &&
    Object.prototype.hasOwnProperty.call(LIFECYCLE_STATUS_MAP, filters.lifecycleStage)
      ? (filters.lifecycleStage as LifecycleStage)
      : undefined;
  if (lifecycleStage) {
    const statuses = LIFECYCLE_STATUS_MAP[lifecycleStage];
    if (Array.isArray(statuses) && statuses.length > 0) {
      conditions.push(claimLifecycleStatusIn(statuses as never));
    }
  }

  // Search filter
  const search = typeof filters.search === 'string' ? filters.search.trim() : '';
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      or(
        ilike(claims.title, pattern),
        ilike(claims.id, pattern),
        ilike(user.email, pattern),
        ilike(user.name, pattern)
      )!
    );
  }

  conditions.push(...listControlConditions(filters, userId));
  return conditions;
}

/**
 * Main V2 list loader.
 * Returns UI-ready operational DTOs with lifecycle stats, or a typed read failure.
 */
export async function getAdminClaimsV2(
  context: ClaimsVisibilityContext,
  filters: AdminClaimsV2Filters = {}
): Promise<AdminClaimsV2Response> {
  const page = Number.isInteger(filters.page) && (filters.page ?? 0) > 0 ? filters.page! : 1;
  const perPage =
    Number.isInteger(filters.perPage) && (filters.perPage ?? 0) > 0 ? filters.perPage! : 20;
  const offset = (page - 1) * perPage;

  try {
    return await withTenantContext(
      { tenantId: context.tenantId, role: context.role },
      async (tx): Promise<AdminClaimsV2Response> => {
        const conditions = buildConditions(context, filters);
        if (filters.diasporaOrigin === 'diaspora') {
          conditions.push(
            inArray(claims.id, buildDiasporaOriginClaimIdsSubquery(context.tenantId))
          );
        }
        const staff = aliasedTable(user, 'staff');

        // db-access-guard: tenant-scoped -- reason: tenant predicate built by admin claims visibility context before this DB call
        const rawRows = await tx
          .select({
            claim: {
              id: claims.id,
              claimNumber: claims.claimNumber,
              userId: claims.userId,
              title: claims.title,
              status: claimLifecycleStatusSql(),
              caseLifecycleState: claims.caseLifecycleState,
              recoveryLifecycleState: claims.recoveryLifecycleState,
              createdAt: claims.createdAt,
              updatedAt: claims.updatedAt,
              assignedAt: claims.assignedAt,
              category: claims.category,
              currency: claims.currency,
              origin: claims.origin,
              originRefId: claims.originRefId,
              statusUpdatedAt: claims.statusUpdatedAt,
            },
            claimant: {
              name: user.name,
              email: user.email,
            },
            staff: {
              name: staff.name,
              email: staff.email,
            },
            branch: {
              id: branches.id,
              code: branches.code,
              name: branches.name,
            },
          })
          .from(claims)
          .leftJoin(user, eq(claims.userId, user.id))
          .leftJoin(staff, eq(claims.staffId, staff.id))
          .leftJoin(branches, eq(claims.branchId, branches.id))
          .where(and(...conditions))
          .orderBy(desc(claims.updatedAt), desc(claims.id))
          .limit(perPage)
          .offset(offset);

        const claimIds = rawRows.map(row => row.claim.id);
        const diasporaOriginsByClaimId = new Map<
          string,
          NonNullable<ReturnType<typeof parseDiasporaOriginFromPublicNote>>
        >();

        if (claimIds.length > 0) {
          const historyRows = await tx
            .select({
              claimId: claimStageHistory.claimId,
              note: claimStageHistory.note,
            })
            .from(claimStageHistory)
            .where(
              and(
                eq(claimStageHistory.tenantId, context.tenantId),
                inArray(claimStageHistory.claimId, claimIds)
              )
            )
            .orderBy(desc(claimStageHistory.createdAt), desc(claimStageHistory.id));

          for (const historyRow of historyRows) {
            if (diasporaOriginsByClaimId.has(historyRow.claimId)) {
              continue;
            }

            const diasporaOrigin = parseDiasporaOriginFromPublicNote(historyRow.note);
            if (diasporaOrigin !== null) {
              diasporaOriginsByClaimId.set(historyRow.claimId, diasporaOrigin);
            }
          }
        }

        const enrichedRows = rawRows.map(row => ({
          ...row,
          claim: {
            ...row.claim,
            diasporaCountry: diasporaOriginsByClaimId.get(row.claim.id)?.country ?? null,
          },
        }));

        // Map to operational rows
        const rows = mapClaimsToOperationalRows(enrichedRows as RawClaimRow[]);

        // Get stats (separate query for all lifecycle counts, same transaction)
        const stats = await readAdminClaimStats(tx, context);

        // Total count for pagination (with filters applied)
        // db-access-guard: tenant-scoped -- reason: tenantId from validated function parameter at current DB boundary
        const [{ totalCount }] = await tx
          .select({ totalCount: count() })
          .from(claims)
          .leftJoin(user, eq(claims.userId, user.id))
          .where(and(...conditions));

        return {
          kind: 'ok',
          rows,
          stats,
          pagination: {
            page,
            perPage,
            totalCount: Number(totalCount ?? 0),
            totalPages: Math.ceil(Number(totalCount ?? 0) / perPage),
          },
        };
      }
    );
  } catch (error) {
    Sentry.captureException(error, {
      extra: {
        tenantId: context.tenantId,
        action: 'getAdminClaimsV2',
      },
    });
    return { kind: 'error', error: 'read_failed' };
  }
}
