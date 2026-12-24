import type { TenantTransaction } from '@interdomestik/database';
import {
  legalEntities,
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
  membershipImportReceipts as events,
  membershipImportRows as imports,
  sponsorContractYears as years,
  sponsorContractYearSeats as seats,
  user,
} from '@interdomestik/database/schema';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { skopjeDate } from '../port/calendar';
import { MAX_PEER_FACTS } from '../prior-paid-import/cross-source-evidence';
import { canonicalVersion } from './mac.server';
import {
  liveSession,
  requireFact,
  type Population,
  type Scope,
  type Target,
} from './protocol.server';

const MAX_CONTRACT_YEARS = 100;

export async function principal(tx: TenantTransaction, s: Scope) {
  requireFact(
    readTenantAuthority(s.authority).purpose === 'session' &&
      (await liveSession(s.authority, s.provider, s.tenant)),
    'forbidden'
  );
  const [row] = await tx
    .select({
      instant: sql<string>`statement_timestamp()::text`,
      ms: sql<string>`extract(epoch from statement_timestamp())*1000`,
    })
    .from(user)
    .innerJoin(legalEntities, eq(legalEntities.tenantId, user.tenantId))
    .where(
      withTenant(
        s.tenant,
        user.tenantId,
        and(
          eq(legalEntities.id, s.entity),
          eq(legalEntities.isActive, true),
          eq(user.id, s.actor),
          eq(user.role, s.role),
          eq(user.tenantClassificationPending, false),
          sql`current_setting('transaction_isolation')='read committed'`,
          sql`current_setting('app.current_actor_id',true)=${user.id}`,
          sql`current_setting('app.current_actor_role',true)=${user.role}`,
          sql`current_setting('app.current_access_tenant_id',true)=${user.tenantId}`,
          sql`current_setting('app.current_tenant_id',true)=${user.tenantId}`
        )
      )
    );
  requireFact(row, 'forbidden');
  const at = new Date(Number(row.ms));
  if (s.portal) s.portal.population = await population(tx, s, s.portal.predecessor, at);
  return { instant: row.instant, at };
}

export const liveImportGrant = (s: Scope) =>
  and(
    eq(assignments.staffUserId, s.actor),
    eq(assignments.capacity, 'import'),
    isNull(assignments.revokedAt),
    lte(assignments.validFrom, sql`statement_timestamp()`),
    gt(assignments.validUntil, sql`statement_timestamp()`)
  );

export function liveAssignments(tx: TenantTransaction, s: Scope) {
  return tx
    .select({
      id: assignments.id,
      entity: assignments.legalEntityId,
      source: assignments.sourceKey,
      sponsor: assignments.sponsorId,
    })
    .from(assignments)
    .where(withTenant(s.tenant, assignments.tenantId, liveImportGrant(s)))
    .orderBy(assignments.id)
    .limit(MAX_PEER_FACTS);
}

/** The actor's own rejected and not yet replaced submission, named by its opaque list ID. */
async function rejectedPredecessor(tx: TenantTransaction, s: Scope, listId: string) {
  const successor = alias(events, 'successor');
  const [row] = await tx
    .select({
      id: lists.id,
      origin: lists.origin,
      source: lists.sourceKey,
      sponsor: lists.sponsorId,
      term: lists.termId,
      year: lists.contractYearId,
      assignmentId: events.assignmentId,
    })
    .from(events)
    .innerJoin(
      lists,
      and(
        eq(lists.tenantId, events.tenantId),
        eq(lists.legalEntityId, events.legalEntityId),
        eq(lists.id, events.listId)
      )
    )
    .leftJoin(
      successor,
      and(eq(successor.tenantId, events.tenantId), eq(successor.previousListId, events.listId))
    )
    .where(
      withTenant(
        s.tenant,
        events.tenantId,
        and(
          eq(events.legalEntityId, s.entity),
          eq(events.operation, 'submit'),
          eq(events.actorId, s.actor),
          eq(lists.id, listId),
          eq(lists.submittedBy, s.actor),
          eq(lists.decision, 'rejected'),
          eq(lists.canonicalizationVersion, canonicalVersion),
          isNull(successor.id)
        )
      )
    )
    .limit(1);
  return row ?? null;
}

/**
 * Assignments, active claims and seats come from one statement, so a revocation between reads can
 * never present a hidden reservation as a complete, empty scope.
 */
async function population(
  tx: TenantTransaction,
  s: Scope,
  predecessor: string | null,
  at: Date
): Promise<Population> {
  const facts = await tx
    .select({
      id: assignments.id,
      entity: assignments.legalEntityId,
      source: assignments.sourceKey,
      sponsor: assignments.sponsorId,
      row: imports.id,
      origin: lists.origin,
      submitter: lists.submittedBy,
      year: imports.contractYearId,
      alias: imports.emailAliasKey,
      member: imports.memberUserId,
      released: imports.identityReleasedAt,
      slot: seats.slot,
    })
    .from(assignments)
    .leftJoin(
      lists,
      and(
        eq(lists.tenantId, assignments.tenantId),
        eq(lists.legalEntityId, assignments.legalEntityId),
        or(eq(lists.sourceKey, assignments.sourceKey), eq(lists.sponsorId, assignments.sponsorId))
      )
    )
    .leftJoin(imports, and(eq(imports.tenantId, lists.tenantId), eq(imports.listId, lists.id)))
    .leftJoin(seats, and(eq(seats.tenantId, imports.tenantId), eq(seats.importRowId, imports.id)))
    .where(withTenant(s.tenant, assignments.tenantId, liveImportGrant(s)))
    .orderBy(assignments.id, imports.id)
    .limit(MAX_PEER_FACTS + 1);
  const contractYears = await tx
    .select({
      id: years.id,
      entity: years.legalEntityId,
      sponsor: years.sponsorId,
      limit: years.currentLimit,
    })
    .from(years)
    .where(withTenant(s.tenant, years.tenantId))
    .orderBy(years.id)
    .limit(MAX_CONTRACT_YEARS + 1);
  const grants = new Map(
    facts.map(({ id, entity, source, sponsor }) => [id, { id, entity, source, sponsor }])
  );
  return {
    at,
    complete: facts.length <= MAX_PEER_FACTS && contractYears.length <= MAX_CONTRACT_YEARS,
    assignments: [...grants.values()],
    reservations: facts.flatMap(({ id: _id, row, origin, submitter, released, ...fact }) =>
      row !== null && origin !== null && submitter !== null
        ? [{ ...fact, origin, submitter, released: released !== null }]
        : []
    ),
    years: contractYears,
    predecessor: predecessor === null ? null : await rejectedPredecessor(tx, s, predecessor),
  };
}

export async function assignment(
  tx: TenantTransaction,
  s: Scope,
  t: Pick<Target, 'source' | 'sponsor'>
) {
  const rows = await tx
    .select({ id: assignments.id })
    .from(assignments)
    .where(
      withTenant(
        s.tenant,
        assignments.tenantId,
        and(
          eq(assignments.legalEntityId, s.entity),
          eq(assignments.staffUserId, s.actor),
          eq(assignments.capacity, s.role === 'staff' ? 'import' : 'decision'),
          sql`${assignments.sourceKey} is not distinct from ${t.source}::text`,
          sql`${assignments.sponsorId} is not distinct from ${t.sponsor}::text`,
          isNull(assignments.revokedAt),
          lte(assignments.validFrom, sql`statement_timestamp()`),
          gt(assignments.validUntil, sql`statement_timestamp()`)
        )
      )
    )
    .limit(2);
  requireFact(rows.length === 1, 'forbidden');
  return rows[0].id;
}

export async function liveYear(
  tx: TenantTransaction,
  s: Scope,
  t: Target,
  agreement: string,
  at: Date
) {
  const day = skopjeDate(at);
  const [year] = await tx
    .select({ capacity: years.currentLimit })
    .from(years)
    .where(
      withTenant(
        s.tenant,
        years.tenantId,
        and(
          eq(years.legalEntityId, s.entity),
          sql`${years.id}=${t.year}`,
          sql`${years.sponsorId}=${t.sponsor}`,
          sql`${years.termId}=${t.term}`,
          eq(years.agreementKey, agreement),
          lte(years.startsOn, sql`${day}::date`),
          gt(years.endsBefore, sql`${day}::date`),
          lte(years.currentLimit, years.signedCeiling)
        )
      )
    );
  requireFact(year);
  return year.capacity;
}

export async function lockOperation(
  tx: TenantTransaction,
  s: Scope,
  namespace: string,
  key: string
) {
  const lockKey = JSON.stringify(['wp18', s.tenant, namespace, key]);
  await tx
    .select({ locked: sql`pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))` })
    .from(sql`(values (1)) as operation_lock(once)`);
}
