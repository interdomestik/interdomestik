import { createHash } from 'node:crypto';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { TABLES } from '../../../../database/test/sponsor-seed.test-support';
import { submissionMac, type Group } from '../evidence.server';
import type { Scope } from '../protocol.server';
import type { ReviewWorld } from './portal-review-fixture.test-support';
import { recordFixture } from './wp18-timing.test-support';

const tables = [
  'tenants',
  'tenant_settings',
  'branches',
  'user',
  'user_roles',
  'member_leads',
  'legal_entities',
  'membership_plans',
  'subscriptions',
  ...TABLES,
  'sponsor_contract_years',
  'sponsor_contract_year_seats',
  'membership_import_assignments',
  'membership_import_lists',
  'membership_import_rows',
  'membership_import_receipts',
  'membership_prior_paid_list_revisions',
  'audit_log',
] as const;
type Table = (typeof tables)[number];
type Fields = Record<string, unknown>;
type Clock = { instant: string; local: string; utc: string };
const clockFields = new Set([
  'created_at',
  'updated_at',
  'added_at',
  'next_attempt_at',
  'dispatched_at',
  'found_at',
  'decided_at',
  'submitted_at',
  'verified_at',
  'occurred_at',
]);
const uuid = '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
const freshId = new RegExp(uuid, 'u');
const seedRef = new RegExp(`^(assignment|agreement):(${uuid.slice(1, -1)})$`, 'u');

function tableRows(db: DisposableClient, tenant: string) {
  const terms = tables.flatMap((table, index) => [
    index === 0 ? db`` : db`union all`,
    db`select ${table}::text as name, to_jsonb(t) as fields from public.${db(table)} t
      where ${db(table === 'tenants' ? 'id' : 'tenant_id')} = ${tenant}`,
  ]);
  return db<{ name: Table; fields: Fields }[]>`${terms}`;
}

async function clock(db: DisposableClient) {
  const [row] = await db<Clock[]>`select to_jsonb(at) #>> '{}' as instant,
    to_jsonb(at::timestamp) #>> '{}' as local, to_jsonb(at at time zone 'UTC') #>> '{}' as utc
    from (select clock_timestamp() as at) sample`;
  return row;
}

function aliases(base: ReviewWorld, rows: Awaited<ReturnType<typeof tableRows>>) {
  const { s, peer, rival, partial, broker } = base;
  const ids = new Map(
    Object.entries({ ...s, peer, rival, partial, broker }).map(([name, id]) => [id, `@${name}`])
  );
  for (const { name, fields } of rows) {
    if (name !== 'membership_import_assignments' || typeof fields.id !== 'string') continue;
    const who = ids.get(String(fields.staff_user_id));
    if (who && !ids.has(fields.id))
      ids.set(fields.id, `assignment:${who}:${fields.capacity}:${fields.source_key ?? 'company'}`);
  }
  return ids;
}

function bind(ids: Map<string, string>, value: unknown, name: string) {
  if (typeof value === 'string' && freshId.test(value)) ids.set(value, name);
}

function uploadAliases(
  ids: Map<string, string>,
  rows: Awaited<ReturnType<typeof tableRows>>,
  staff: Scope,
  bytes: Uint8Array,
  group: Group
) {
  const list = rows.find(row => row.name === 'membership_import_lists')?.fields;
  if (!list) return;
  bind(ids, list.id, '@list');
  bind(ids, list.upload_key, '@upload');
  const receipt = rows.find(row => row.name === 'membership_import_receipts')?.fields;
  const row = rows.find(row => row.name === 'membership_import_rows')?.fields;
  bind(ids, receipt?.id, '@receipt');
  bind(ids, row?.id, '@import-row');
  const file = staff.mac('file', bytes);
  ids.set(file, '@file-mac');
  ids.set(group.digest, '@list-digest');
  ids.set(group.rows[0].alias, '@row-alias');
  ids.set(group.rows[0].ref, '@row-evidence');
  if (typeof list.upload_key === 'string')
    ids.set(submissionMac(staff, list.upload_key, file, [group], [null]), '@request-mac');
}

function clockRule(table: Table, field: string, value: string, start: Clock, end: Clock) {
  if (!clockFields.has(field)) return value;
  const zoned = /(?:Z|[+-]\d{2}:\d{2})$/u.test(value);
  const plain = table === 'audit_log' ? 'utc' : 'local';
  const kind = zoned ? 'instant' : plain;
  const asDate = (text: string) => Date.parse(zoned ? text : text + 'Z');
  const time = asDate(value);
  return time >= asDate(start[kind]) && time <= asDate(end[kind]) ? '@fixture-clock' : value;
}

function normalize(
  table: Table,
  field: string,
  value: unknown,
  ids: Map<string, string>,
  start: Clock,
  end: Clock
): unknown {
  if (Array.isArray(value))
    return value.map(item => normalize(table, field, item, ids, start, end));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, normalize(table, key, item, ids, start, end)])
    );
  if (typeof value !== 'string') return value;
  const exact = ids.get(value);
  if (exact !== undefined) return exact;
  const emailId = value.endsWith('@example.test') ? ids.get(value.slice(0, -13)) : undefined;
  if (emailId !== undefined) return emailId + '@example.test';
  const match = seedRef.exec(value);
  if (match) return match[1] + ':@fixture-reference';
  return clockRule(table, field, value, start, end);
}

async function uploadTimes(db: DisposableClient, tenant: string) {
  return db<{ verification: boolean; receipt: boolean; audit: boolean }[]>`
    select l.submitted_at=l.verified_at as verification,
      l.submitted_at=r.occurred_at as receipt,
      r.occurred_at at time zone 'UTC'=a.created_at as audit
    from membership_import_lists l
    left join membership_import_receipts r on r.tenant_id=l.tenant_id and r.list_id=l.id
    left join audit_log a on a.tenant_id=l.tenant_id and a.id=r.id
    where l.tenant_id=${tenant}`;
}

/** Read committed rows from the existing observer before any scheduled changes or request. */
export async function sampleFixture(db: DisposableClient) {
  const start = await clock(db);
  return async (base: ReviewWorld, staff: Scope, bytes: Uint8Array, group: Group) => {
    const rows = await tableRows(db, base.s.tenant);
    const times = await uploadTimes(db, base.s.tenant);
    const end = await clock(db);
    const ids = aliases(base, rows);
    uploadAliases(ids, rows, staff, bytes, group);
    const canonical = rows
      .map(({ name, fields }) =>
        JSON.stringify([name, normalize(name, '', fields, ids, start, end)])
      )
      .sort((left, right) => Number(left > right) - Number(left < right));
    const counts = Object.fromEntries(tables.map(name => [name, 0]));
    for (const row of rows) counts[row.name] += 1;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([canonical, times]))
      .digest('hex');
    recordFixture({ fingerprint, tables: counts });
  };
}
