import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  legalEntities,
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
  membershipImportReceipts as events,
  membershipPriorPaidListRevisions as revisions,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, desc, eq, exists, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { liveAssignments, liveImportGrant, principal } from './access.server';
import { scopeOf, type ImportFixture } from './fixture.server';
import { canonicalVersion } from './mac.server';
import { SUPPORTED } from './portal-reads.server';
import type { Scope } from './protocol.server';

export const PAGE_SIZE = 20;

/** Current effect of a list. A revocation comes only from its matching revision row. */
export function currentEffect(tx: TenantTransaction) {
  const revoked = tx
    .select({ one: sql`1` })
    .from(revisions)
    .where(
      and(
        eq(revisions.tenantId, lists.tenantId),
        eq(revisions.legalEntityId, lists.legalEntityId),
        eq(revisions.listId, lists.id),
        eq(revisions.digest, lists.digest),
        eq(revisions.revision, 2),
        eq(revisions.eventKind, 'revoked')
      )
    );
  return sql<string>`case when ${exists(revoked)} then 'revoked' else coalesce(${lists.decision},'pending') end`;
}

/** One page of the actor's own submissions under each recorded, still exact, assignment. */
export function readStaffImports(s: Scope, fixture: ImportFixture, page: number) {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    const grants = await liveAssignments(tx, s);
    const active = await tx
      .select({ id: legalEntities.id })
      .from(legalEntities)
      .where(withTenant(s.tenant, legalEntities.tenantId, eq(legalEntities.isActive, true)))
      .orderBy(legalEntities.id);
    const known = grants.filter(
      grant =>
        active.some(entity => entity.id === grant.entity) &&
        fixture.scopes.some(
          scope =>
            scope.entity === grant.entity &&
            scope.target.source === grant.source &&
            scope.target.sponsor === grant.sponsor
        )
    );
    // Two live assignments for one target are ambiguous: neither exposes its history.
    const exact = known.filter(
      grant =>
        known.filter(
          other =>
            other.entity === grant.entity &&
            other.source === grant.source &&
            other.sponsor === grant.sponsor
        ).length === 1
    );
    const entities = fixture.entities.filter(({ id }) => known.some(grant => grant.entity === id));
    if (exact.length === 0) return { entities, submissions: [], hasMore: false };
    const targets: (SQL | undefined)[] = [];
    for (const grant of exact) {
      targets.push(
        and(
          eq(lists.legalEntityId, grant.entity),
          sql`${lists.sourceKey} is not distinct from ${grant.source}::text`,
          sql`${lists.sponsorId} is not distinct from ${grant.sponsor}::text`
        )
      );
    }
    const successor = alias(events, 'successor');
    const rows = await tx
      .select({
        listId: lists.id,
        entity: lists.legalEntityId,
        origin: lists.origin,
        source: lists.sourceKey,
        sponsor: lists.sponsorId,
        year: lists.contractYearId,
        position: lists.uploadPosition,
        total: lists.uploadListCount,
        rowCount: lists.rowCount,
        submittedAt: sql<string>`extract(epoch from ${lists.submittedAt})*1000`,
        verifiedAt: sql<string>`extract(epoch from ${lists.verifiedAt})*1000`,
        recorded: events.outcome,
        current: currentEffect(tx),
        replaced: isNotNull(successor.id),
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
            eq(events.actorId, s.actor),
            eq(events.operation, 'submit'),
            eq(lists.submittedBy, s.actor),
            inArray(lists.origin, SUPPORTED),
            eq(lists.canonicalizationVersion, canonicalVersion),
            or(...targets),
            // Checked here, never by an ID that an earlier statement read.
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
                      liveImportGrant(s),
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
      )
      .orderBy(desc(lists.submittedAt), lists.uploadKey, lists.uploadPosition)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE);
    const submissions = rows.slice(0, PAGE_SIZE).flatMap(row => {
      const label = scopeOf(fixture, row)?.label;
      const { origin: _o, source: _s, sponsor: _p, year: _y, replaced, ...item } = row;
      return label
        ? [
            {
              ...item,
              label,
              submittedAt: new Date(Number(item.submittedAt)).toISOString(),
              verifiedAt: new Date(Number(item.verifiedAt)).toISOString(),
              correctable: item.current === 'rejected' && !replaced,
            },
          ]
        : [];
    });
    await principal(tx, s);
    return { entities, submissions, hasMore: rows.length > PAGE_SIZE };
  });
}
