import type { TenantTransaction } from '@interdomestik/database';
import { auditLog, branches, user } from '@interdomestik/database/schema';
import { and, desc, eq, gte, lt, or, sql } from 'drizzle-orm';

// The tenant the database session is bound to; the row-level policy enforces the same value, this
// predicate keeps the query itself tenant-scoped as well.
const currentAccessTenant = sql<string>`(select current_setting('app.current_access_tenant_id', true))::text`;

// A row without a timestamp sorts as the oldest instead of vanishing from the viewer. The
// coalesce is written inline at each use: the tenant guard (C1) refuses a held or returned sql
// expression over audit_log.

export const AUDIT_LOG_PAGE_SIZE = 50;
const ACTION_CHOICES_LIMIT = 200;

export type AuditLogCursor = { createdAt: string; id: string };

export type AuditLogQuery = {
  limit: number;
  cursor?: AuditLogCursor;
  action?: string;
  /** Inclusive day, YYYY-MM-DD in the pilot time zone. */
  from?: string;
  /** Inclusive day, YYYY-MM-DD in the pilot time zone. */
  to?: string;
};

/**
 * The only fields the viewer ever reads: who, what, on which entity, when, and the actor's branch.
 * `audit_log.metadata` (and any other content-bearing column) is deliberately never selected.
 */
export type AuditLogItem = {
  id: string;
  createdAt: string | null;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  branchId: string | null;
  branchName: string | null;
};

export type AuditLogPage = {
  items: AuditLogItem[];
  cursor: AuditLogCursor | null;
  /** Distinct action names of this tenant, for the filter. */
  actions: string[];
};

// Start of the local day, as a UTC timestamp.
export const dayStart = (day: string) =>
  sql`((${day}::date)::timestamp at time zone 'Europe/Skopje') at time zone 'UTC'`;

// Exclusive upper bound of an inclusive local day: the next local midnight. The day is advanced in
// date space before the zone applies, because adding 24 hours to a UTC instant is wrong on the two
// days a year the local day is 23 or 25 hours long.
export const nextDayStart = (day: string) =>
  sql`((((${day}::date) + 1)::timestamp) at time zone 'Europe/Skopje') at time zone 'UTC'`;

export async function listTenantAuditLog(
  tx: TenantTransaction,
  { limit, cursor, action, from, to }: AuditLogQuery
): Promise<AuditLogPage> {
  const pageSize = Math.min(limit, AUDIT_LOG_PAGE_SIZE);
  const rows = await tx
    .select({
      id: auditLog.id,
      createdAt: sql<
        string | null
      >`to_char(${auditLog.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      sortAt: sql<string>`to_char(coalesce(${auditLog.createdAt}, 'epoch'::timestamp), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      actorId: auditLog.actorId,
      actorName: user.name,
      actorRole: auditLog.actorRole,
      action: auditLog.action,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      branchId: branches.id,
      branchName: branches.name,
    })
    .from(auditLog)
    .leftJoin(user, and(eq(user.id, auditLog.actorId), eq(user.tenantId, auditLog.tenantId)))
    .leftJoin(
      branches,
      and(eq(branches.id, user.branchId), eq(branches.tenantId, auditLog.tenantId))
    )
    .where(
      and(
        eq(auditLog.tenantId, currentAccessTenant),
        action ? eq(auditLog.action, action) : undefined,
        from
          ? gte(sql`coalesce(${auditLog.createdAt}, 'epoch'::timestamp)`, dayStart(from))
          : undefined,
        to
          ? lt(sql`coalesce(${auditLog.createdAt}, 'epoch'::timestamp)`, nextDayStart(to))
          : undefined,
        cursor
          ? or(
              lt(
                sql`coalesce(${auditLog.createdAt}, 'epoch'::timestamp)`,
                sql`${cursor.createdAt}::timestamp`
              ),
              and(
                eq(
                  sql`coalesce(${auditLog.createdAt}, 'epoch'::timestamp)`,
                  sql`${cursor.createdAt}::timestamp`
                ),
                lt(auditLog.id, cursor.id)
              )
            )
          : undefined
      )
    )
    .orderBy(desc(sql`coalesce(${auditLog.createdAt}, 'epoch'::timestamp)`), desc(auditLog.id))
    .limit(pageSize + 1);

  const actionRows = await tx
    .selectDistinct({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.tenantId, currentAccessTenant))
    .orderBy(auditLog.action)
    .limit(ACTION_CHOICES_LIMIT);

  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    items: page.map(({ sortAt: _sortAt, ...item }) => item),
    cursor: rows.length > pageSize && last ? { createdAt: last.sortAt, id: last.id } : null,
    actions: actionRows.map(row => row.action),
  };
}
