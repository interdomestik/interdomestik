import { and, auditLog, claims, eq } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { gte, inArray, lt, or, sql } from 'drizzle-orm';

import type { AccessWindow } from './refused';

export type PersonAccess = {
  actorId: string | null;
  /** Every role the person acted in, sorted and separated by a comma. */
  actorRole: string | null;
  openings: number;
  cases: number;
  /** Cases opened that are not assigned to this person at the time of the review. */
  casesNotAssigned: number;
  refusals: number;
  unknownRefusals: number;
};
export type CaseAccessReview = {
  openings: number;
  refusals: number;
  unknownRefusals: number;
  people: PersonAccess[];
};

/** Who opened how many cases, and who was refused, in one tenant and window: ids and figures only. */
export async function readCaseAccessReview(
  authority: TenantAuthority,
  { from, to }: AccessWindow
): Promise<CaseAccessReview> {
  const { tenantId } = readTenantAuthority(authority);
  const people = await withTenantAuthority(authority, tx =>
    tx
      .select({
        actorId: auditLog.actorId,
        actorRole: sql<
          string | null
        >`string_agg(distinct ${auditLog.actorRole}, ',' order by ${auditLog.actorRole})`,
        openings: sql<number>`count(*) filter (where ${auditLog.action} = 'case.opened')::int`,
        cases: sql<number>`count(distinct ${auditLog.entityId}) filter (where ${auditLog.action} = 'case.opened')::int`,
        casesNotAssigned: sql<number>`count(distinct ${auditLog.entityId}) filter (
          where ${auditLog.action} = 'case.opened'
            and ${claims.staffId} is distinct from ${auditLog.actorId})::int`,
        refusals: sql<number>`count(*) filter (where ${auditLog.action} <> 'case.opened')::int`,
        unknownRefusals: sql<number>`count(*) filter (
          where ${auditLog.action} = 'action.refused'
            and coalesce(${auditLog.metadata} #>> '{subject,id}', 'unknown') = 'unknown')::int`,
      })
      .from(auditLog)
      .leftJoin(claims, and(eq(auditLog.action, 'case.opened'), eq(claims.id, auditLog.entityId)))
      .where(
        and(
          eq(auditLog.tenantId, tenantId),
          gte(auditLog.createdAt, from),
          lt(auditLog.createdAt, to),
          or(
            inArray(auditLog.action, ['case.opened', 'document.forbidden']),
            and(
              eq(auditLog.action, 'action.refused'),
              sql`${auditLog.metadata} #>> '{subject,type}' in ('claim', 'document', 'share_pack')`
            )
          )
        )
      )
      .groupBy(auditLog.actorId)
      .orderBy(sql`count(*) desc`, auditLog.actorId)
  );
  return {
    openings: people.reduce((sum, person) => sum + person.openings, 0),
    refusals: people.reduce((sum, person) => sum + person.refusals, 0),
    unknownRefusals: people.reduce((sum, person) => sum + person.unknownRefusals, 0),
    people,
  };
}
