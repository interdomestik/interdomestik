import { randomUUID } from 'node:crypto';
import type { DisposableClient } from '../src/disposable-client';
import {
  insert,
  createSponsorScope,
  seedSponsorRows,
  serial,
  uid,
  START,
  type FixtureWrite,
  type Row,
  type Scope,
  type Tx,
} from './sponsor-seed.test-support';
import { records, ref, digest } from './wp09-import-records.fixture';
import { insertRecord } from './wp09-import.fixture';

export async function addActor(
  db: DisposableClient | Tx,
  s: Scope,
  role: string,
  write?: FixtureWrite
) {
  const id = uid();
  await insert(
    db,
    'user',
    {
      id,
      tenant_id: s.tenant,
      name: 'Synthetic',
      email: id + '@example.test',
      emailVerified: false,
      createdAt: START,
      updatedAt: START,
      role,
    },
    write
  );
  return id;
}

export async function grant(
  db: DisposableClient | Tx,
  s: Scope,
  actor: string,
  capacity: string,
  source: string | null,
  patch: Row = {},
  write?: FixtureWrite
) {
  const id = uid();
  await insert(
    db,
    'membership_import_assignments',
    {
      tenant_id: s.tenant,
      legal_entity_id: s.entity,
      id,
      staff_user_id: actor,
      capacity,
      source_key: source,
      sponsor_id: source ? null : s.sponsors,
      approved_by: s.user,
      evidence_ref: ref('assignment'),
      valid_from: '2000-01-01T00:00:00Z',
      valid_until: '2041-01-01T00:00:00Z',
      ...patch,
    },
    write
  );
  return id;
}

export type ImportSeedBatch = { tx: Tx; write: FixtureWrite };

export async function seedImport(db: DisposableClient, batch?: ImportSeedBatch) {
  const { tx = db, write } = batch ?? {};
  const s = createSponsorScope();
  await seedSponsorRows(tx, s, undefined, write);
  const staff = tx`update public."user" set role='staff' where id=${s.staff}`;
  await (write ? write(staff) : staff);
  const admin = tx`update public."user" set role='tenant_admin' where id=${s.user}`;
  await (write ? write(admin) : admin);
  s.decider = await addActor(tx, s, 'tenant_admin', write);
  s.other = await addActor(tx, s, 'tenant_admin', write);
  await serial(
    [
      ['submit', s.staff, 'import'],
      ['decide', s.decider, 'decision'],
      ['otherGrant', s.other, 'decision'],
    ],
    async ([name, actor, capacity]) => {
      s[name] = await grant(tx, s, actor, capacity, 'direct', undefined, write);
      s[name + 'Company'] = await grant(tx, s, actor, capacity, null, undefined, write);
    }
  );
  const year = records(s).sponsor_contract_years;
  s.year = year.id;
  const yearRow = { ...year, starts_on: '2020-01-01' };
  if (batch) await insertRecord(batch.tx, 'sponsor_contract_years', yearRow, write);
  else await db.begin(tx => insertRecord(tx, 'sponsor_contract_years', yearRow));
  return s;
}

export async function directList(tx: Tx, s: Scope, patch: Row = {}, rowPatch: Row = {}) {
  const id = uid();
  const [{ instant }] = await tx<{ instant: string }[]>`select clock_timestamp()::text as instant`;
  const list = {
    id,
    tenant_id: s.tenant,
    legal_entity_id: s.entity,
    origin: 'prior_paid_individual',
    source_key: 'direct',
    upload_key: id,
    upload_position: 1,
    upload_list_count: 1,
    upload_fingerprint: digest(id),
    template_version: '1',
    canonicalization_version: 'wp18-v1-key1',
    digest: digest(id),
    row_count: 1,
    submitted_by: s.staff,
    verified_by: s.staff,
    submitted_at: instant,
    verified_at: instant,
    ...patch,
  };
  const { submitted_at, verified_at, ...fields } = list;
  await tx`insert into ${tx('membership_import_lists')} (${tx(Object.keys(fields))}, submitted_at, verified_at)
    select ${tx(fields)}, ${submitted_at}::text::timestamptz, ${verified_at}::text::timestamptz`;
  const row = {
    id: uid(),
    tenant_id: s.tenant,
    legal_entity_id: s.entity,
    list_id: id,
    origin: list.origin,
    source_row: 1,
    email_alias_key: digest(uid()),
    evidence_class: 'receipt',
    evidence_ref: ref('receipt'),
    source_paid_through: '2040-12-31',
    ...rowPatch,
  };
  await insert(tx, 'membership_import_rows', row);
  const receipt = {
    id: randomUUID(),
    tenant_id: s.tenant,
    legal_entity_id: s.entity,
    operation: 'submit',
    operation_key: list.upload_key,
    actor_id: s.staff,
    assignment_id: s.submit,
    list_id: id,
    origin: list.origin,
    digest: list.digest,
    request_mac: digest('submit'),
    outcome: 'submitted',
    occurred_at: list.submitted_at,
  };
  return { list, row, receipt };
}

export async function audit(tx: Tx, r: Row) {
  await insert(tx, 'audit_log', {
    id: r.id,
    tenant_id: r.tenant_id,
    actor_id: r.actor_id,
    action: 'member_import.' + r.outcome,
    entity_type: 'membership_import_list',
    entity_id: r.list_id,
  });
}

export async function submitDirect(tx: Tx, s: Scope, patch: Row = {}) {
  const result = await directList(tx, s, patch);
  await insertTimedEvidence(tx, 'membership_import_receipts', result.receipt);
  await audit(tx, result.receipt);
  return result;
}

export async function insertTimedEvidence(
  db: DisposableClient | Tx,
  table: 'membership_import_receipts' | 'membership_prior_paid_list_revisions',
  { occurred_at, ...fields }: Row & { occurred_at: string }
) {
  // Let PostgreSQL parse microseconds and infinity without a JavaScript Date round trip.
  await db`insert into ${db(table)} (${db(Object.keys(fields))}, occurred_at)
    select ${db(fields)}, ${occurred_at}::text::timestamptz`;
}

export async function decideDirect(
  tx: Tx,
  s: Scope,
  id: string,
  actor: string,
  assignment: string,
  choice: string,
  request: string | { key: string; mac: string } = uid()
) {
  const { key, mac } =
    typeof request === 'string' ? { key: request, mac: digest(request) } : request;
  const [list] = await tx<{ digest: string; at: string }[]>`update public.membership_import_lists
    set decision=${choice},decided_by=${actor},decided_digest=digest,decided_at=clock_timestamp()
    where tenant_id=${s.tenant} and legal_entity_id=${s.entity} and id=${id} and decision is null
    returning digest,decided_at::text as at`;
  if (!list) return false;
  const common = {
    tenant_id: s.tenant,
    legal_entity_id: s.entity,
    list_id: id,
    origin: 'prior_paid_individual',
    digest: list.digest,
    occurred_at: list.at,
  };
  const receipt = {
    ...common,
    id: randomUUID(),
    actor_id: actor,
    assignment_id: assignment,
    operation: 'decide',
    operation_key: key,
    outcome: choice,
    request_mac: mac,
    reason_code: choice === 'rejected' ? 'duplicate' : null,
  };
  await insertTimedEvidence(tx, 'membership_import_receipts', receipt);
  if (choice === 'approved')
    await insertTimedEvidence(tx, 'membership_prior_paid_list_revisions', {
      ...common,
      revision: 1,
      event_kind: 'approved',
      actor_user_id: actor,
    });
  await audit(tx, receipt);
  return true;
}
