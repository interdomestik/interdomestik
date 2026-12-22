import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  membershipImportLists as lists,
  membershipImportReceipts as events,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, inArray } from 'drizzle-orm';
import { skopjeDate } from '../port/calendar';
import { assignment, liveYear, lockOperation, principal } from './access.server';
import { comparePopulation, prepareGroups, submissionMac, type Group } from './evidence.server';
import { completePopulation } from './fixture-population.server';
import { scopeOf, type ImportFixture } from './fixture.server';
import { previewMemberImportDiagnostics } from './preview-diagnostics';
import {
  selects,
  shownGroups,
  type BoundGroup,
  type OriginalRequest,
  type readIntent,
} from './proof.server';
import {
  Refusal,
  requireFact,
  type PortalCheck,
  type Request,
  type Scope,
} from './protocol.server';
import { mapInOrder, outcome, receipts, type Outcome } from './receipts.server';

export const SUPPORTED = ['prior_paid_individual', 'prior_paid_company'];

/**
 * The receipts of one key, or none when the set cannot be shown. `receipts` reads the assignment
 * again after its rows, so its refusal says only that the visibility changed in between.
 */
export async function visibleReceipts(
  tx: TenantTransaction,
  s: Scope,
  operation: Request['operation'],
  key: string
) {
  try {
    return await receipts(tx, s, operation, key);
  } catch (error) {
    if (error instanceof Refusal) return [];
    throw error;
  }
}

/**
 * The actor's complete receipt set for one submit key, with its recorded predecessor vector and
 * its request MAC verified from recorded facts only. Null when no receipt is visible, and also when
 * the current assignments hide the set or part of it: a hidden receipt reads like no receipt.
 */
async function recordedUpload(tx: TenantTransaction, s: Scope, key: string) {
  const rows = await visibleReceipts(tx, s, 'submit', key);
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
  // The assignment was replaced after the first statement.
  if (facts.length !== rows.length) return null;
  const file = rows[0].fingerprint;
  requireFact(
    facts.every(
      (fact, i) =>
        fact.listId === rows[i].id && fact.submitter === s.actor && fact.verifier === s.actor
    ) && rows.every(row => row.fingerprint === file && SUPPORTED.includes(row.origin))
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
    await principal(tx, s);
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
 * Recorded content: a list with the digest of any group of the sheet, visible under the actor's
 * current assignments. Any one of them blocks the write. It does not say by whom.
 */
async function recordedContent(tx: TenantTransaction, s: Scope, digests: readonly string[]) {
  const [found] = await tx
    .select({ key: lists.uploadKey })
    .from(lists)
    .where(
      withTenant(
        s.tenant,
        lists.tenantId,
        and(eq(lists.legalEntityId, s.entity), inArray(lists.digest, [...digests]))
      )
    )
    .limit(1);
  return found ?? null;
}

/** True when content with one of these digests is recorded, else null. */
export function uploadRecorded(s: Scope, digests: readonly string[]) {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    const found = await recordedContent(tx, s, digests);
    await principal(tx, s);
    return found ? true : null;
  });
}

/**
 * An earlier upload of the same content. `lists` are the actor's own visible receipts under another
 * key, else null: a peer's upload, this key's own and one with a hidden receipt all read alike.
 */
async function earlierUpload(
  tx: TenantTransaction,
  s: Scope,
  groups: readonly Group[],
  key: string
) {
  const prior = await recordedContent(
    tx,
    s,
    groups.map(group => group.digest)
  );
  if (!prior) return null;
  const hidden = { previous: [], lists: null };
  if (prior.key === key) return hidden;
  const found = await recordedUpload(tx, s, prior.key).catch((error: unknown) => {
    // A receipt set that the current assignments show in part is no visible result either.
    if (error instanceof Refusal) return null;
    throw error;
  });
  const complete =
    found?.rows.length === groups.length &&
    found.rows.every((row, i) => row.digest === groups[i].digest);
  return complete ? { previous: found.previous, lists: found.lists } : hidden;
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
    // A recorded selector was checked when it was written. Any other one is checked first.
    const settled = earlier?.lists && selects(earlier.previous, s.portal.predecessor);
    const shown = settled ? [] : shownGroups(s.entity, s.portal, groups);
    if (earlier)
      return earlier.lists
        ? ({ status: 'existing_upload', lists: earlier.lists } as const)
        : ({ status: 'recorded' } as const);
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
