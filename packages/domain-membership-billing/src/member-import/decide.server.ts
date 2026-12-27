import type { TenantTransaction } from '@interdomestik/database';
import {
  membershipImportLists as lists,
  membershipImportRows as imports,
  sponsorContractYearSeats as seats,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { assignment, liveYear, principal } from './access.server';
import { comparePopulation, prepareGroups, sameTarget } from './evidence.server';
import { canonicalVersion } from './mac.server';
import { decisionMac, requireFact, type Decide, type Scope } from './protocol.server';
import { appendEffect, outcome, receipts } from './receipts.server';

function pendingList(s: Scope, q: Decide) {
  const pending = and(
    eq(lists.legalEntityId, s.entity),
    eq(lists.id, q.listId),
    eq(lists.digest, q.digest),
    isNull(lists.decision)
  );
  return withTenant(s.tenant, lists.tenantId, pending);
}

export async function parent(tx: TenantTransaction, s: Scope, q: Decide, lock: boolean) {
  const query = tx
    .select({
      origin: lists.origin,
      source: lists.sourceKey,
      sponsor: lists.sponsorId,
      term: lists.termId,
      year: lists.contractYearId,
      revision: lists.commercialRevision,
      position: lists.uploadPosition,
      total: lists.uploadListCount,
      template: lists.templateVersion,
      version: lists.canonicalizationVersion,
      count: lists.rowCount,
      submitter: lists.submittedBy,
      verifier: lists.verifiedBy,
      file: lists.uploadFingerprint,
    })
    .from(lists)
    .where(pendingList(s, q));
  const [list] = await (lock ? query.for('update') : query);
  requireFact(list);
  requireFact(list.version === canonicalVersion && list.template === '1', 'import_unavailable');
  requireFact(list.submitter !== s.actor && list.verifier !== s.actor, 'forbidden');
  requireFact(
    list.origin === 'prior_paid_individual' || list.origin === 'prior_paid_company',
    'forbidden'
  );
  return { ...list, origin: list.origin } as const;
}

type Parent = Awaited<ReturnType<typeof parent>>;

export async function checkRows(
  tx: TenantTransaction,
  s: Scope,
  q: Decide,
  list: Parent,
  at: Date
) {
  const pending = and(
    eq(imports.legalEntityId, s.entity),
    eq(imports.listId, q.listId),
    eq(imports.origin, list.origin),
    sql`${imports.contractYearId} is not distinct from ${list.year}::text`,
    eq(imports.fulfillmentState, 'pending'),
    isNull(imports.identityReleasedAt),
    isNull(imports.memberUserId)
  );
  const rows = await tx
    .select({
      position: imports.sourceRow,
      alias: imports.emailAliasKey,
      ref: imports.evidenceRef,
      kind: imports.evidenceClass,
      through: sql<string | null>`${imports.sourcePaidThrough}::text`,
      slot: seats.slot,
      capacity: seats.yearCurrentLimit,
    })
    .from(imports)
    .leftJoin(
      seats,
      and(
        eq(seats.tenantId, imports.tenantId),
        eq(seats.legalEntityId, imports.legalEntityId),
        eq(seats.importRowId, imports.id),
        eq(seats.contractYearId, imports.contractYearId)
      )
    )
    .where(withTenant(s.tenant, imports.tenantId, pending))
    .orderBy(imports.sourceRow);
  requireFact(
    rows.length === list.count &&
      rows.every((r, i) => r.position === i + 1 && (r.slot === null) === (list.year === null))
  );
  if (q.choice === 'rejected') return rows;
  const bytes = await s.provider.review(s.tenant, s.entity, q.listId);
  requireFact(bytes, 'import_unavailable');
  const [group] = await prepareGroups(s, new Uint8Array(bytes), at, list);
  requireFact(
    group.digest === q.digest && sameTarget(group.target, list) && group.rows.length === rows.length
  );
  const capacity = list.year ? await liveYear(tx, s, list, group.agreement, at) : null;
  requireFact(
    rows.every((r, i) => {
      const expected = group.rows[i];
      return (
        r.alias === expected.alias &&
        r.ref === expected.ref &&
        r.kind === expected.evidenceClass &&
        r.through === expected.through &&
        r.capacity === capacity
      );
    })
  );
  await comparePopulation(s, [group], q.key, list.file, q.listId);
  return rows;
}

export async function decide(tx: TenantTransaction, s: Scope, q: Decide, write: boolean) {
  const mac = decisionMac(s, q);
  const prior = await receipts(tx, s, 'decide', q.key);
  if (prior.length || !write) return outcome(prior, mac);
  const initial = await parent(tx, s, q, false);
  const grant = await assignment(tx, s, initial);
  const list = await parent(tx, s, q, true);
  const { at } = await principal(tx, s);
  requireFact(grant === (await assignment(tx, s, list)), 'forbidden');
  await s.provider.decision?.confirm(tx, s, at);
  await checkRows(tx, s, q, list, at);
  const { instant } = await principal(tx, s);
  const changed = await tx
    .update(lists)
    .set({
      decision: q.choice,
      decidedBy: s.actor,
      decidedAt: instant,
      decidedDigest: lists.digest,
    })
    .where(pendingList(s, q))
    .returning({ id: lists.id });
  requireFact(changed.length === 1);
  await appendEffect(tx, s, q, {
    id: q.listId,
    origin: list.origin,
    digest: q.digest,
    count: list.count,
    assignmentId: grant,
    instant,
    mac,
  });
  if (q.choice === 'approved') {
    const { at: written } = await principal(tx, s);
    await s.provider.decision?.refresh(tx, s, written);
    await checkRows(tx, s, q, list, written);
  }
  return outcome(await receipts(tx, s, 'decide', q.key), mac);
}
