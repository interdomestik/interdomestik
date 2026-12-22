import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  legalEntities,
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
  membershipImportReceipts as events,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { MAX_PEER_FACTS } from '../prior-paid-import/cross-source-evidence';
import { principal } from './access.server';
import { covers, scopeOf, type FixtureScope, type ImportFixture } from './fixture.server';
import { canonicalVersion } from './mac.server';
import { SUPPORTED } from './portal-reads.server';
import { requireFact, type Scope } from './protocol.server';
import type { ReviewItem, ReviewLists } from './review-contract.server';
import { currentEffect, PAGE_SIZE } from './staff-lists.server';

export type Delegation = Readonly<{ scope: FixtureScope }>;

export const liveDecisionGrant = (s: Scope) =>
  and(
    eq(assignments.staffUserId, s.actor),
    eq(assignments.capacity, 'decision'),
    isNull(assignments.revokedAt),
    lte(assignments.validFrom, sql`statement_timestamp()`),
    gt(assignments.validUntil, sql`statement_timestamp()`)
  );

/** Fixture targets with exactly one live delegation. An ambiguous target exposes nothing. */
export async function delegations(tx: TenantTransaction, s: Scope, fixture: ImportFixture) {
  const grants = await tx
    .select({
      id: assignments.id,
      entity: assignments.legalEntityId,
      source: assignments.sourceKey,
      sponsor: assignments.sponsorId,
    })
    .from(assignments)
    .innerJoin(
      legalEntities,
      and(
        eq(legalEntities.tenantId, assignments.tenantId),
        eq(legalEntities.id, assignments.legalEntityId),
        eq(legalEntities.isActive, true)
      )
    )
    .where(withTenant(s.tenant, assignments.tenantId, liveDecisionGrant(s)))
    .limit(MAX_PEER_FACTS + 1);
  requireFact(grants.length <= MAX_PEER_FACTS, 'import_unavailable');
  return fixture.scopes.flatMap((scope): Delegation[] => {
    const live = grants.filter(grant => covers(grant, scope));
    return live.length === 1 ? [{ scope }] : [];
  });
}

/**
 * Lists this delegate may review: supported origin, exact delegated target, and an actor who is
 * neither the submitter nor the verifier. Each comparison stands alone.
 */
function reviewable(s: Scope, delegated: readonly Delegation[]) {
  const targets: (SQL | undefined)[] = [];
  for (const { scope } of delegated) {
    const { entity, target } = scope;
    targets.push(
      and(
        eq(lists.legalEntityId, entity),
        eq(lists.origin, target.origin),
        sql`${lists.sourceKey} is not distinct from ${target.source}::text`,
        sql`${lists.sponsorId} is not distinct from ${target.sponsor}::text`,
        sql`${lists.contractYearId} is not distinct from ${target.year}::text`
      )
    );
  }
  return and(
    ne(lists.submittedBy, s.actor),
    ne(lists.verifiedBy, s.actor),
    inArray(lists.origin, SUPPORTED),
    eq(lists.canonicalizationVersion, canonicalVersion),
    eq(lists.templateVersion, '1'),
    or(...targets)
  );
}

const instant = (ms: string) => new Date(Number(ms)).toISOString();

/**
 * Reviewable lists with the actor's own receipt, if any. RLS hides every other receipt too. The
 * live assignment of the receipt is checked here, never by an ID that an earlier statement read.
 */
export function selectItems(
  tx: TenantTransaction,
  s: Scope,
  delegated: readonly Delegation[],
  extra: ReturnType<typeof and>
) {
  return tx
    .select({
      listId: lists.id,
      entity: lists.legalEntityId,
      origin: lists.origin,
      source: lists.sourceKey,
      sponsor: lists.sponsorId,
      year: lists.contractYearId,
      version: lists.templateVersion,
      rowCount: lists.rowCount,
      submittedAt: sql<string>`extract(epoch from ${lists.submittedAt})*1000`,
      verifiedAt: sql<string>`extract(epoch from ${lists.verifiedAt})*1000`,
      decidedAt: sql<string | null>`extract(epoch from ${lists.decidedAt})*1000`,
      current: currentEffect(tx),
      recorded: events.outcome,
      reason: events.reasonCode,
      // A set operation has no row order of its own, so each row carries its place. Pending rows
      // have no decidedAt, so submittedAt orders them; id makes this and both arm orders total.
      place: sql<number>`(row_number() over (order by ${lists.decidedAt} desc, case when ${lists.decidedAt} is null then ${lists.submittedAt} end asc, ${lists.id} asc))::int`,
    })
    .from(lists)
    .leftJoin(
      events,
      and(
        eq(events.tenantId, lists.tenantId),
        eq(events.legalEntityId, lists.legalEntityId),
        eq(events.listId, lists.id),
        eq(events.operation, 'decide'),
        eq(events.actorId, s.actor),
        inArray(
          events.assignmentId,
          tx
            .select({ id: assignments.id })
            .from(assignments)
            .where(
              withTenant(
                s.tenant,
                assignments.tenantId,
                and(
                  liveDecisionGrant(s),
                  eq(assignments.legalEntityId, lists.legalEntityId),
                  or(
                    eq(assignments.sourceKey, lists.sourceKey),
                    eq(assignments.sponsorId, lists.sponsorId)
                  )
                )
              )
            )
        )
      )
    )
    .where(withTenant(s.tenant, lists.tenantId, and(reviewable(s, delegated), extra)));
}
type Row = Awaited<ReturnType<typeof selectItems>>[number];

export function itemOf(fixture: ImportFixture, row: Row): ReviewItem {
  const label = scopeOf(fixture, row)?.label;
  const entityName = fixture.entities.find(({ id }) => id === row.entity)?.name;
  requireFact(label && entityName, 'import_unavailable');
  const { listId, entity, version, rowCount, current, recorded, reason } = row;
  return {
    listId,
    entity,
    entityName,
    label,
    version,
    rowCount,
    current,
    submittedAt: instant(row.submittedAt),
    verifiedAt: instant(row.verifiedAt),
    decidedAt: row.decidedAt === null ? null : instant(row.decidedAt),
    own: recorded === null ? null : { recorded, reason },
  };
}

/**
 * One bounded page of pending lists, oldest first, and one of decided lists, newest first. Both come
 * from one statement and so from one snapshot: under Read Committed a decision committed between two
 * statements would show its list as pending and as decided in one answer.
 */
export function readReviewLists(
  s: Scope,
  fixture: ImportFixture,
  pages: { pendingPage: number; historyPage: number }
): Promise<ReviewLists> {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    const delegated = await delegations(tx, s, fixture);
    if (delegated.length === 0) {
      return { assigned: false, pending: [], morePending: false, history: [], moreHistory: false };
    }
    const rows = await unionAll(
      selectItems(tx, s, delegated, isNull(lists.decision))
        .orderBy(asc(lists.submittedAt), asc(lists.id))
        .limit(PAGE_SIZE + 1)
        .offset((pages.pendingPage - 1) * PAGE_SIZE),
      selectItems(tx, s, delegated, isNotNull(lists.decision))
        .orderBy(desc(lists.decidedAt), asc(lists.id))
        .limit(PAGE_SIZE + 1)
        .offset((pages.historyPage - 1) * PAGE_SIZE)
    );
    await principal(tx, s);
    rows.sort((left, right) => left.place - right.place);
    const pending = rows.filter(row => row.decidedAt === null);
    const history = rows.filter(row => row.decidedAt !== null);
    const shown = (page: Row[]) => page.slice(0, PAGE_SIZE).map(row => itemOf(fixture, row));
    return {
      assigned: true,
      pending: shown(pending),
      morePending: pending.length > PAGE_SIZE,
      history: shown(history),
      moreHistory: history.length > PAGE_SIZE,
    };
  });
}
