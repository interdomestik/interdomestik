import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@interdomestik/database';
import {
  auditLog,
  membershipImportLists as lists,
  membershipImportReceipts as events,
  membershipPriorPaidListRevisions as revisions,
} from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, exists, sql } from 'drizzle-orm';
import { assignment } from './access.server';
import { canonicalVersion } from './mac.server';
import { requireFact, type Request, type Scope } from './protocol.server';

type Effect = Awaited<ReturnType<typeof receipts>>[number];
export type Outcome = { listId: string; digest: string; recorded: string; current: string }[];

export async function receipts(
  tx: TenantTransaction,
  s: Scope,
  operation: Request['operation'],
  key: string
) {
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
  const rows = await tx
    .select({
      id: lists.id,
      digest: lists.digest,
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
      fingerprint: lists.uploadFingerprint,
      key: events.operationKey,
      recorded: events.outcome,
      requestMac: events.requestMac,
      assignmentId: events.assignmentId,
      current: sql<string>`case when ${exists(revoked)} then 'revoked' else coalesce(${lists.decision},'pending') end`,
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
          eq(events.operation, operation),
          eq(events.operationKey, key)
        )
      )
    )
    .orderBy(lists.uploadPosition);
  await mapInOrder(rows, async (row, index) => {
    requireFact(row.version === canonicalVersion && row.template === '1', 'import_unavailable');
    requireFact(
      operation === 'decide'
        ? rows.length === 1
        : row.position === index + 1 && row.total === rows.length
    );
    requireFact((await assignment(tx, s, row)) === row.assignmentId, 'forbidden');
  });
  return rows;
}

export function outcome(rows: Effect[], mac: string): Outcome {
  requireFact(rows.length > 0 && rows.every(r => r.requestMac === mac));
  return rows.map(({ id, digest, recorded, current }) => ({
    listId: id,
    digest,
    recorded,
    current,
  }));
}

type Event = {
  id: string;
  origin: string;
  digest: string;
  count: number;
  assignmentId: string;
  instant: string;
  mac: string;
  previous?: string | null;
};
export async function appendEffect(tx: TenantTransaction, s: Scope, q: Request, event: Event) {
  const receipt = randomUUID();
  const { id, origin, digest, assignmentId, instant, mac, count } = event;
  const effect = q.operation === 'submit' ? 'submitted' : q.choice;
  const reason = 'reason' in q ? q.reason : null;
  await tx.insert(events).values({
    id: receipt,
    legalEntityId: s.entity,
    operation: q.operation,
    operationKey: q.key,
    assignmentId,
    listId: id,
    origin,
    digest,
    requestMac: mac,
    outcome: effect,
    occurredAt: instant,
    reasonCode: reason,
    previousListId: event.previous ?? null,
    actorId: s.actor,
    tenantId: s.tenant,
  });
  if (effect === 'approved') {
    await tx.execute(sql`insert into public.membership_prior_paid_list_revisions
      (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,actor_user_id,occurred_at)
      values (${s.tenant},${s.entity},${id},${origin},${digest},1,'approved',${s.actor},${instant})`);
  }
  await tx.insert(auditLog).values({
    id: receipt,
    action: 'member_import.' + effect,
    entityType: 'membership_import_list',
    entityId: id,
    metadata: { legalEntityId: s.entity, count, reason },
    createdAt: sql`${instant}::timestamptz at time zone 'UTC'`,
    actorId: s.actor,
    actorRole: s.role,
    tenantId: s.tenant,
  });
}

// A transaction must finish each check or write before starting the next one.
export function mapInOrder<T, R>(
  items: readonly T[],
  step: (item: T, index: number) => Promise<R>
) {
  return items.reduce<Promise<R[]>>(async (previous, item, index) => {
    const results = await previous;
    results.push(await step(item, index));
    return results;
  }, Promise.resolve([]));
}
