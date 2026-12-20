import type { TenantTransaction } from '@interdomestik/database';
import { sql } from 'drizzle-orm';
import { assignment, liveYear, principal } from './access.server';
import { comparePopulation, prepareGroups, sameTarget } from './evidence.server';
import { canonicalVersion } from './mac.server';
import { decisionMac, requireFact, type Decide, type Scope, type Target } from './protocol.server';
import { appendEffect, outcome, receipts } from './receipts.server';

type Parent = Target & {
  position: number;
  total: number;
  count: number;
  version: string;
  template: string;
  submitter: string;
  verifier: string;
  file: string;
};
async function parent(tx: TenantTransaction, s: Scope, q: Decide, lock: boolean) {
  const [list] = await tx.execute<Parent>(sql`
    select origin,source_key as source,sponsor_id as sponsor,term_id as term,contract_year_id as year,
      commercial_revision as revision,upload_position as position,upload_list_count as total,row_count as count,
      template_version as template,canonicalization_version as version,submitted_by as submitter,verified_by as verifier,
      upload_fingerprint as file
    from public.membership_import_lists
    where tenant_id=${s.tenant} and legal_entity_id=${s.entity} and id=${q.listId}
      and digest=${q.digest} and decision is null ${lock ? sql`for update` : sql``}`);
  requireFact(list);
  requireFact(list.version === canonicalVersion && list.template === '1', 'import_unavailable');
  requireFact(list.submitter !== s.actor && list.verifier !== s.actor, 'forbidden');
  requireFact(
    list.origin === 'prior_paid_individual' || list.origin === 'prior_paid_company',
    'forbidden'
  );
  return list;
}

async function checkRows(tx: TenantTransaction, s: Scope, q: Decide, list: Parent, at: Date) {
  const rows = await tx.execute<{
    position: number;
    alias: string;
    ref: string;
    kind: string;
    through: string;
    slot: number | null;
    capacity: number | null;
  }>(sql`
    select r.source_row as position,r.email_alias_key as alias,r.evidence_ref as ref,r.evidence_class as kind,
      r.source_paid_through::text as through,seat.slot,seat.year_current_limit as capacity
    from public.membership_import_rows r left join public.sponsor_contract_year_seats seat
      on seat.tenant_id=r.tenant_id and seat.legal_entity_id=r.legal_entity_id
      and seat.import_row_id=r.id and seat.contract_year_id=r.contract_year_id
    where r.tenant_id=${s.tenant} and r.legal_entity_id=${s.entity} and r.list_id=${q.listId}
      and r.origin=${list.origin} and r.contract_year_id is not distinct from ${list.year}::text
      and r.fulfillment_state='pending' and r.identity_released_at is null and r.member_user_id is null
    order by r.source_row`);
  requireFact(
    rows.length === list.count &&
      rows.every((r, i) => r.position === i + 1 && (r.slot === null) === (list.year === null))
  );
  if (q.choice === 'rejected') return;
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
  await checkRows(tx, s, q, list, at);
  const { instant } = await principal(tx, s);
  const changed = await tx.execute<{ id: string }>(sql`update public.membership_import_lists
    set decision=${q.choice},decided_by=${s.actor},decided_at=${instant},decided_digest=digest
    where tenant_id=${s.tenant} and legal_entity_id=${s.entity} and id=${q.listId}
      and digest=${q.digest} and decision is null returning id`);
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
  if (q.choice === 'approved') await checkRows(tx, s, q, list, (await principal(tx, s)).at);
  return outcome(await receipts(tx, s, 'decide', q.key), mac);
}
