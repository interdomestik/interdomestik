import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '@interdomestik/database';
import { sql } from 'drizzle-orm';
import { assignment, liveYear, lockOperation, principal } from './access.server';
import { comparePopulation, prepareGroups, submissionMac, type Group } from './evidence.server';
import { canonicalVersion } from './mac.server';
import { requireFact, type Scope, type Submit } from './protocol.server';
import { appendEffect, outcome, receipts } from './receipts.server';

async function availableSlots(tx: TenantTransaction, s: Scope, g: Group, at: Date) {
  const { target: t, agreement } = g;
  if (!t.year) return null;
  const capacity = await liveYear(tx, s, t, agreement, at);
  const used = await tx.execute<{
    slot: number;
  }>(sql`select slot from public.sponsor_contract_year_seats
    where tenant_id=${s.tenant} and legal_entity_id=${s.entity} and contract_year_id=${t.year}`);
  const occupied = new Set(used.map(r => r.slot));
  const slots = Array.from({ length: capacity }, (_, i) => i + 1).filter(i => !occupied.has(i));
  requireFact(slots.length >= g.rows.length);
  return { capacity, slots };
}

async function insertGroup(
  tx: TenantTransaction,
  s: Scope,
  q: Submit,
  g: Group,
  claim: {
    file: string;
    mac: string;
    previous: string | null;
    instant: string;
    assignmentId: string;
    seats: Awaited<ReturnType<typeof availableSlots>>;
  }
) {
  const { target: t, digest, position, total, rows } = g;
  const { file, instant, seats } = claim;
  const id = randomUUID();
  await tx.execute(sql`insert into public.membership_import_lists
    (id,tenant_id,legal_entity_id,origin,source_key,sponsor_id,term_id,contract_year_id,commercial_revision,
     upload_key,upload_position,upload_list_count,upload_fingerprint,template_version,canonicalization_version,
     digest,row_count,submitted_by,submitted_at,verified_by,verified_at)
    values (${id},${s.tenant},${s.entity},${t.origin},${t.source},${t.sponsor},${t.term},${t.year},${t.revision},
     ${q.key},${position},${total},${file},'1',${canonicalVersion},${digest},${rows.length},
     ${s.actor},${instant},${s.actor},${instant})`);
  const ids = rows.map(() => randomUUID());
  const values = rows.map(
    (row, i) => sql`(${ids[i]},${s.tenant},${s.entity},${id},${t.year},${t.origin},
    ${i + 1},${row.alias},${row.evidenceClass},${row.ref},${row.through})`
  );
  await tx.execute(sql`insert into public.membership_import_rows
    (id,tenant_id,legal_entity_id,list_id,contract_year_id,origin,source_row,email_alias_key,evidence_class,evidence_ref,source_paid_through)
    values ${sql.join(values, sql`,`)}`);
  if (seats) {
    const reservations = ids.map(
      (rowId, i) => sql`(${randomUUID()},${s.tenant},${s.entity},${t.year},${rowId},
      ${seats.slots[i]},${seats.capacity},${instant})`
    );
    await tx.execute(sql`insert into public.sponsor_contract_year_seats
      (id,tenant_id,legal_entity_id,contract_year_id,import_row_id,slot,year_current_limit,reserved_at)
      values ${sql.join(reservations, sql`,`)}`);
  }
  await appendEffect(tx, s, q, { id, origin: t.origin, digest, count: rows.length, ...claim });
}

async function findUpload(
  tx: TenantTransaction,
  s: Scope,
  q: Submit,
  groups: Group[],
  file: string,
  previous: (string | null)[],
  exactOnly: boolean
) {
  const [claim] = await tx.execute<{ key: string }>(sql`
    select upload_key as key from public.membership_import_lists where tenant_id=${s.tenant}
      and (upload_key=${q.key} or digest=${groups[0].digest})
    order by (upload_key=${q.key}) desc limit 1`);
  if (!claim) return null;
  requireFact(!exactOnly || claim.key === q.key);
  const found = await receipts(tx, s, 'submit', claim.key);
  requireFact(
    found.length === groups.length && found.every((r, i) => r.digest === groups[i].digest)
  );
  const originalFile = claim.key === q.key ? file : found[0].fingerprint;
  return outcome(found, submissionMac(s, claim.key, originalFile, groups, previous));
}

export async function submit(
  tx: TenantTransaction,
  s: Scope,
  q: Submit,
  mode: 'write' | 'lookup' | 'race'
) {
  const file = s.mac('file', q.bytes);
  const before = await prepareGroups(s, q.bytes, (await principal(tx, s)).at);
  const grants = [];
  for (const g of before) grants.push(await assignment(tx, s, g.target));
  const years = new Set(before.flatMap(g => (g.target.year ? [g.target.year] : [])));
  for (const year of [...years].sort()) await lockOperation(tx, s, 'year', year);
  const { at, instant } = await principal(tx, s);
  const groups = await prepareGroups(s, q.bytes, at);
  const previous = q.predecessors ?? groups.map(() => null);
  const mac = submissionMac(s, q.key, file, groups, previous);
  for (const [i, g] of groups.entries()) {
    requireFact(
      g.digest === before[i].digest && grants[i] === (await assignment(tx, s, g.target)),
      'forbidden'
    );
  }
  const prior = await findUpload(tx, s, q, groups, file, previous, mode === 'lookup');
  if (prior) return prior;
  requireFact(mode === 'write', mode === 'lookup' ? 'import_unavailable' : 'conflict');
  await comparePopulation(s, groups, q.key, file, null);
  const seats = [];
  for (const g of groups) seats.push(await availableSlots(tx, s, g, at));
  for (const [i, g] of groups.entries()) {
    await insertGroup(tx, s, q, g, {
      file,
      instant,
      mac,
      previous: previous[i],
      seats: seats[i],
      assignmentId: grants[i],
    });
  }
  const final = await principal(tx, s);
  const checked = await prepareGroups(s, q.bytes, final.at);
  requireFact(mac === submissionMac(s, q.key, file, checked, previous));
  return outcome(await receipts(tx, s, 'submit', q.key), mac);
}
