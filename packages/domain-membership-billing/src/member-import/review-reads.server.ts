import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
  membershipImportRows as imports,
  sponsorContractYears as years,
  sponsorContractYearSeats as seats,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, or } from 'drizzle-orm';
import { MAX_PEER_FACTS } from '../prior-paid-import/cross-source-evidence';
import { assignment, lockOperation, principal } from './access.server';
import { checkRows, parent } from './decide.server';
import { scopeOf, type ImportFixture } from './fixture.server';
import { visibleReceipts } from './portal-reads.server';
import type { DecisionIntent, ShownDecision } from './proof.server';
import {
  decisionMac,
  Refusal,
  requireFact,
  type Decide,
  type Population,
  type Scope,
} from './protocol.server';
import { outcome } from './receipts.server';
import { sheetOf, type ReviewFacts } from './review-evidence.server';
import { delegations, itemOf, liveDecisionGrant, selectItems } from './review-lists.server';

/**
 * Everything the delegate's assignments expose, without the list under review. Assignments, claims
 * and seats come from one statement, so a revocation between reads cannot look like an empty scope.
 */
async function comparable(
  tx: TenantTransaction,
  s: Scope,
  listId: string,
  at: Date
): Promise<Population> {
  const facts = await tx
    .select({
      grant: {
        id: assignments.id,
        entity: assignments.legalEntityId,
        source: assignments.sourceKey,
        sponsor: assignments.sponsorId,
      },
      list: { id: lists.id, origin: lists.origin, submitter: lists.submittedBy },
      claim: {
        year: imports.contractYearId,
        alias: imports.emailAliasKey,
        member: imports.memberUserId,
        releasedAt: imports.identityReleasedAt,
      },
      claimId: imports.id,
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
    .where(withTenant(s.tenant, assignments.tenantId, liveDecisionGrant(s)))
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
    .limit(MAX_PEER_FACTS + 1);
  return {
    at,
    complete: facts.length <= MAX_PEER_FACTS && contractYears.length <= MAX_PEER_FACTS,
    assignments: [...new Map(facts.map(({ grant }) => [grant.id, grant])).values()],
    reservations: facts.flatMap(({ grant, list, claim, claimId, slot }) => {
      if (!list || !claim || claimId === null || list.id === listId) return [];
      const { entity, source, sponsor } = grant;
      const { year, alias, member, releasedAt } = claim;
      const { origin, submitter } = list;
      const released = releasedAt !== null;
      return [{ entity, source, sponsor, origin, submitter, year, alias, member, released, slot }];
    }),
    years: contractYears,
    predecessor: null,
  };
}

/** After the approval write only the population can still change; the sheet is immutable. */
export async function refreshPopulation(
  tx: TenantTransaction,
  s: Scope,
  facts: ReviewFacts,
  at: Date
) {
  requireFact(facts.current, 'import_unavailable');
  const population = await comparable(tx, s, facts.current.listId, at);
  facts.current = { ...facts.current, population };
}

/** The displayed evidence of one pending list, also recomputed at the locked decision point. */
export async function pendingEvidence(
  tx: TenantTransaction,
  s: Scope,
  fixture: ImportFixture,
  facts: ReviewFacts,
  listId: string,
  at: Date
): Promise<ShownDecision> {
  const [found] = await tx
    .select({ digest: lists.digest })
    .from(lists)
    .where(
      withTenant(
        s.tenant,
        lists.tenantId,
        and(eq(lists.legalEntityId, s.entity), eq(lists.id, listId))
      )
    );
  requireFact(found, 'forbidden');
  const { digest } = found;
  const base = { operation: 'decide', entity: s.entity, key: listId, listId, digest } as const;
  const approve: Decide = { ...base, choice: 'approved' };
  const list = await parent(tx, s, approve, false);
  requireFact(scopeOf(fixture, { entity: s.entity, ...list }), 'forbidden');
  const assignmentId = await assignment(tx, s, list);
  // The structure of the list must hold for either choice.
  const rows = await checkRows(
    tx,
    s,
    { ...base, choice: 'rejected', reason: 'proof_invalid' },
    list,
    at
  );
  const aliases = rows.map(row => row.alias);
  facts.current = {
    listId,
    year: list.year,
    bytes: sheetOf(fixture, s.mac, s.entity, aliases),
    population: await comparable(tx, s, listId, at),
    mac: s.mac,
  };
  let approval: ShownDecision['approval'] = 'ready';
  try {
    await checkRows(tx, s, approve, list, at);
  } catch (error) {
    // Only a business refusal is an answer; a failed read must fail the request.
    if (!(error instanceof Refusal)) throw error;
    approval = error.code === 'import_unavailable' ? 'unavailable' : 'changed';
  }
  return {
    listId,
    digest,
    assignmentId,
    approval,
    submitter: list.submitter,
    verifier: list.verifier,
    capacity: rows[0].capacity,
    rows: rows.map(({ position, alias, ref, kind, through }) => ({
      position,
      alias,
      ref,
      kind,
      through,
    })),
  };
}

/**
 * One reviewable list in its current state. Everything outside the delegation reads like a list that
 * never existed. The own receipt is left out: only its exact read, done last, may answer with it.
 */
async function currentItem(
  tx: TenantTransaction,
  s: Scope,
  fixture: ImportFixture,
  listId: string
) {
  const delegated = (await delegations(tx, s, fixture)).filter(
    ({ scope }) => scope.entity === s.entity
  );
  requireFact(delegated.length > 0, 'forbidden');
  const [row] = await selectItems(tx, s, delegated, eq(lists.id, listId)).limit(1);
  requireFact(row, 'forbidden');
  return { ...itemOf(fixture, row), own: null };
}

/** The terminal state of a list, or null while it is pending. */
export function readDecided(s: Scope, fixture: ImportFixture, listId: string) {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    const item = await currentItem(tx, s, fixture, listId);
    await principal(tx, s);
    return item.current === 'pending' ? null : ({ status: 'decided', item } as const);
  });
}

export function readReview(s: Scope, fixture: ImportFixture, facts: ReviewFacts, listId: string) {
  return withPrincipalTenantContext(s.authority, async tx => {
    const { at } = await principal(tx, s);
    const item = await currentItem(tx, s, fixture, listId);
    if (item.current !== 'pending') {
      await principal(tx, s);
      return { status: 'decided', item } as const;
    }
    let shown: ShownDecision;
    try {
      shown = await pendingEvidence(tx, s, fixture, facts, listId, at);
    } catch (error) {
      if (!(error instanceof Refusal && error.code === 'conflict')) throw error;
      // The list may have been decided after the first statement. Its current state then answers.
      const again = await currentItem(tx, s, fixture, listId);
      if (again.current === 'pending') throw error;
      await principal(tx, s);
      return { status: 'decided', item: again } as const;
    }
    await principal(tx, s);
    return { status: 'pending', item, shown, at } as const;
  });
}

/**
 * Receipt-first recovery of the original decision, under the decide operation lock and from
 * recorded facts only. Null when no receipt is visible, also when the current assignment hides it:
 * that proves neither commit nor rollback.
 */
export function readRecordedDecision(
  s: Scope,
  fixture: ImportFixture,
  q:
    | Pick<Extract<Decide, { choice: 'approved' }>, 'key' | 'entity' | 'listId' | 'choice'>
    | Pick<
        Extract<Decide, { choice: 'rejected' }>,
        'key' | 'entity' | 'listId' | 'choice' | 'reason'
      >,
  intent: DecisionIntent
) {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    await lockOperation(tx, s, 'decide', q.key);
    await principal(tx, s);
    const rows = await visibleReceipts(tx, s, 'decide', q.key);
    await principal(tx, s);
    if (rows.length === 0) return null;
    const [row] = rows;
    requireFact(
      row.id === q.listId && scopeOf(fixture, { entity: s.entity, ...row }) && intent.binds(row)
    );
    const [recorded] = outcome(
      rows,
      decisionMac(s, { ...q, operation: 'decide', digest: row.digest })
    );
    return recorded;
  });
}
