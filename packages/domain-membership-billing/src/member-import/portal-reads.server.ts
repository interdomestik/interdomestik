import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  legalEntities,
  membershipImportLists as lists,
  membershipImportReceipts as events,
  membershipPriorPaidListRevisions as revisions,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, desc, eq, exists, inArray, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { skopjeDate } from '../port/calendar';
import { assignment, liveAssignments, liveYear, lockOperation, principal } from './access.server';
import { comparePopulation, prepareGroups, submissionMac, type Group } from './evidence.server';
import { completePopulation } from './fixture-population.server';
import { scopeOf, type ImportFixture } from './fixture.server';
import { canonicalVersion } from './mac.server';
import { previewMemberImportDiagnostics } from './preview-diagnostics';
import {
  selects,
  shownGroups,
  type BoundGroup,
  type OriginalRequest,
  type readIntent,
} from './proof.server';
import { requireFact, type PortalCheck, type Scope } from './protocol.server';
import { mapInOrder, outcome, receipts, type Outcome } from './receipts.server';

export const PAGE_SIZE = 20;
export const SUPPORTED = ['prior_paid_individual', 'prior_paid_company'];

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

/**
 * The actor's complete receipt set for one submit key, with its recorded predecessor vector and
 * its request MAC verified from recorded facts only. Null when no receipt is visible.
 */
async function recordedUpload(tx: TenantTransaction, s: Scope, key: string) {
  const rows = await receipts(tx, s, 'submit', key);
  if (rows.length === 0) return null;
  const facts = await tx
    .select({
      listId: events.listId,
      previous: events.previousListId,
      submitter: lists.submittedBy,
      verifier: lists.verifiedBy,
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
    .where(
      withTenant(
        s.tenant,
        events.tenantId,
        and(
          eq(events.legalEntityId, s.entity),
          eq(events.actorId, s.actor),
          eq(events.operation, 'submit'),
          eq(events.operationKey, key)
        )
      )
    )
    .orderBy(lists.uploadPosition);
  const file = rows[0].fingerprint;
  requireFact(
    facts.length === rows.length &&
      facts.every(
        (fact, i) =>
          fact.listId === rows[i].id && fact.submitter === s.actor && fact.verifier === s.actor
      ) &&
      rows.every(row => row.fingerprint === file && SUPPORTED.includes(row.origin))
  );
  const previous = facts.map(fact => fact.previous);
  const verified = outcome(rows, submissionMac(s, key, file, rows, previous));
  return { rows, previous, file, lists: verified };
}

/**
 * Receipt-first recovery shared by outcome, renewal and submit replay. It takes the same operation
 * lock as a submission and uses neither the CSV parser nor current business evidence, so an expired
 * sheet or proof cannot hide a committed receipt. The transaction ends before any write attempt.
 */
export function readRecorded(
  s: Scope,
  fixture: ImportFixture,
  q: OriginalRequest,
  intent: ReturnType<typeof readIntent>
): Promise<Outcome | null> {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    await lockOperation(tx, s, 'submit', q.key);
    await principal(tx, s);
    const found = await recordedUpload(tx, s, q.key);
    if (!found) return null;
    const { rows, previous, file } = found;
    const bound: BoundGroup[] = rows.map((row, i) => ({
      digest: row.digest,
      previous: previous[i],
      assignmentId: row.assignmentId,
    }));
    requireFact(
      file === q.file &&
        selects(previous, q.predecessor) &&
        rows.every(row => scopeOf(fixture, { entity: s.entity, ...row })) &&
        intent.binds(bound)
    );
    return found.lists;
  });
}

/**
 * The actor's own earlier upload of the same content. The list names the key that recorded it, so
 * `own` needs no receipt: an ended assignment hides the receipt and leaves the list.
 */
async function earlierUpload(
  tx: TenantTransaction,
  s: Scope,
  groups: readonly Group[],
  key: string
) {
  const [prior] = await tx
    .select({ key: lists.uploadKey })
    .from(lists)
    .where(
      withTenant(
        s.tenant,
        lists.tenantId,
        and(
          eq(lists.legalEntityId, s.entity),
          eq(lists.submittedBy, s.actor),
          eq(lists.digest, groups[0].digest)
        )
      )
    )
    .limit(1);
  if (!prior) return null;
  if (prior.key === key) return { own: true, previous: [], lists: [] };
  const found = await recordedUpload(tx, s, prior.key);
  requireFact(
    found?.rows.length === groups.length &&
      found.rows.every((row, i) => row.digest === groups[i].digest)
  );
  return { own: false, previous: found.previous, lists: found.lists };
}

/**
 * The complete read-only check behind preview, renewal and the submit preflight. It runs in one
 * principal transaction that ends before any S2a attempt starts, so a pool of one is enough.
 */
export function evaluateUpload(
  s: Scope & { portal: PortalCheck },
  fixture: ImportFixture,
  q: { bytes: Uint8Array; key: string; file: string }
) {
  return withPrincipalTenantContext(s.authority, async tx => {
    const { at } = await principal(tx, s);
    requireFact(
      s.portal.population?.assignments.some(item => item.entity === s.entity),
      'forbidden'
    );
    const format = previewMemberImportDiagnostics(q.bytes, skopjeDate(at));
    if (!format.ok) return { status: 'format', preview: format } as const;
    const groups = await prepareGroups(s, q.bytes, at);
    await mapInOrder(groups, group => assignment(tx, s, group.target));
    completePopulation(fixture, s.mac, s.portal.population);
    const earlier = await earlierUpload(tx, s, groups, q.key);
    // Own and recorded selectors were checked when they were written. Any other one is checked first.
    const settled = earlier && (earlier.own || selects(earlier.previous, s.portal.predecessor));
    const shown = settled ? [] : shownGroups(s.entity, s.portal, groups);
    if (earlier)
      return { status: 'existing_upload', own: earlier.own, lists: earlier.lists } as const;
    await mapInOrder(groups, ({ target, agreement }) =>
      target.year === null ? Promise.resolve(null) : liveYear(tx, s, target, agreement, at)
    );
    await comparePopulation(s, groups, q.key, q.file, null);
    return {
      status: 'eligible',
      at,
      shown,
      groups: groups.map(({ target, position, rows }) => ({
        position,
        rowCount: rows.length,
        label: fixture.scopes.find(
          ({ entity, target: known }) =>
            entity === s.entity && known.source === target.source && known.year === target.year
        )?.label,
      })),
    } as const;
  });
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
            inArray(
              events.assignmentId,
              exact.map(grant => grant.id)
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
