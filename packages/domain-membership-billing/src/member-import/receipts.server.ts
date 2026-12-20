import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@interdomestik/database';
import { sql } from 'drizzle-orm';
import { assignment } from './access.server';
import { canonicalVersion } from './mac.server';
import { requireFact, type Request, type Scope, type Target } from './protocol.server';

type Effect = Target & {
  id: string;
  digest: string;
  position: number;
  total: number;
  recorded: string;
  current: string;
  requestMac: string;
  assignmentId: string;
  version: string;
  template: string;
  key: string;
  fingerprint: string;
};
export type Outcome = { listId: string; digest: string; recorded: string; current: string }[];

export async function receipts(
  tx: TenantTransaction,
  s: Scope,
  operation: Request['operation'],
  key: string
) {
  const rows = await tx.execute<Effect>(sql`
    select l.id,l.digest,l.origin,l.source_key as source,l.sponsor_id as sponsor,l.term_id as term,
      l.contract_year_id as year,l.commercial_revision as revision,
      l.upload_position as position,l.upload_list_count as total,l.upload_fingerprint as fingerprint,
      l.canonicalization_version as version,l.template_version as template,
      r.operation_key as key,r.outcome as recorded,r.request_mac as "requestMac",r.assignment_id as "assignmentId",
      case when exists(select from public.membership_prior_paid_list_revisions j
        where j.tenant_id=l.tenant_id and j.legal_entity_id=l.legal_entity_id and j.list_id=l.id
          and j.digest=l.digest and j.revision=2 and j.event_kind='revoked') then 'revoked'
        else coalesce(l.decision,'pending') end as current
    from public.membership_import_receipts r join public.membership_import_lists l
      on l.tenant_id=r.tenant_id and l.legal_entity_id=r.legal_entity_id and l.id=r.list_id
    where r.tenant_id=${s.tenant} and r.legal_entity_id=${s.entity} and r.actor_id=${s.actor}
      and r.operation=${operation} and r.operation_key=${key}
    order by l.upload_position`);
  for (const [index, row] of rows.entries()) {
    requireFact(row.version === canonicalVersion && row.template === '1', 'import_unavailable');
    requireFact(
      operation === 'decide'
        ? rows.length === 1
        : row.position === index + 1 && row.total === rows.length
    );
    requireFact((await assignment(tx, s, row)) === row.assignmentId, 'forbidden');
  }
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
  await tx.execute(sql`insert into public.membership_import_receipts
    (id,tenant_id,legal_entity_id,operation,operation_key,actor_id,assignment_id,list_id,
      origin,digest,request_mac,outcome,occurred_at,reason_code,previous_list_id)
    values (${receipt},${s.tenant},${s.entity},${q.operation},${q.key},${s.actor},${assignmentId},
      ${id},${origin},${digest},${mac},${effect},${instant},${reason},${event.previous ?? null})`);
  if (effect === 'approved') {
    await tx.execute(sql`insert into public.membership_prior_paid_list_revisions
      (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,actor_user_id,occurred_at)
      values (${s.tenant},${s.entity},${id},${origin},${digest},1,'approved',${s.actor},${instant})`);
  }
  await tx.execute(sql`insert into public.audit_log
    (id,tenant_id,actor_id,actor_role,action,entity_type,entity_id,metadata,created_at)
    values (${receipt},${s.tenant},${s.actor},${s.role},${'member_import.' + effect},'membership_import_list',
      ${id},${JSON.stringify({ legalEntityId: s.entity, count, reason })}::jsonb,${instant}::timestamptz at time zone 'UTC')`);
}
