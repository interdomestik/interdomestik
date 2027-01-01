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
type Row = { name: Table; fields: Fields };
type Clock = { instant: string; local: string; utc: string };
type Upload = { listId: string; key: string };
type FixtureActors = Pick<ReviewWorld, 's' | 'peer' | 'rival' | 'partial' | 'broker'>;
type FixtureGroup = Pick<Group, 'digest'> & {
  rows: readonly Pick<Group['rows'][number], 'alias' | 'ref'>[];
};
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
const compareText = (left: string, right: string) => Number(left > right) - Number(left < right);

async function tableRows(db: DisposableClient, tenant: string) {
  const terms = tables.flatMap((table, index) => [
    index === 0 ? db`` : db`union all`,
    db`select ${table}::text as name, to_jsonb(t) as fields from public.${db(table)} t
      where ${db(table === 'tenants' ? 'id' : 'tenant_id')} = ${tenant}`,
  ]);
  return await db<Row[]>`${terms}`;
}

async function clock(db: DisposableClient) {
  const [row] = await db<Clock[]>`select to_jsonb(at) #>> '{}' as instant,
    to_jsonb(at::timestamp) #>> '{}' as local, to_jsonb(at at time zone 'UTC') #>> '{}' as utc
    from (select clock_timestamp() as at) sample`;
  return row;
}

function bind(ids: Map<string, string>, value: string, name: string) {
  if (!ids.has(value)) ids.set(value, name);
}

function bindFresh(ids: Map<string, string>, value: unknown, name: string) {
  if (typeof value === 'string' && freshId.test(value)) bind(ids, value, name);
}

function aliases(base: FixtureActors, rows: Row[]) {
  const { s, peer, rival, partial, broker } = base;
  const scope = { ...s, peer, rival, partial, broker };
  const ids = new Map<string, string>();
  for (const [name, id] of Object.entries(scope).sort(([a], [b]) => compareText(a, b))) {
    if (typeof id === 'string') bind(ids, id, `@seed:${name}`);
  }
  const grants = new Map<string, string[]>();
  for (const { name, fields } of rows) {
    if (name !== 'membership_import_assignments' || typeof fields.id !== 'string') continue;
    const who = typeof fields.staff_user_id === 'string' && ids.get(fields.staff_user_id);
    if (!who) continue;
    const sponsor = normalize(fields.sponsor_id, ids);
    const slot = JSON.stringify([who, fields.capacity, fields.source_key, sponsor]);
    const matches = grants.get(slot) ?? [];
    matches.push(fields.id);
    grants.set(slot, matches);
  }
  for (const [slot, matches] of grants) {
    // An unexpected duplicate has no stable slot. Keep its exact ID rather than merging it.
    if (matches.length === 1) bind(ids, matches[0], `@grant:${slot}`);
  }
  bindReferenceAliases(ids, rows);
  return ids;
}

function bindReferenceAliases(ids: Map<string, string>, rows: Row[]) {
  let refs = 0;
  const sources = rows.flatMap(({ name, fields }) => {
    const id = typeof fields.id === 'string' && ids.get(fields.id);
    let value: unknown;
    if (name === 'membership_import_assignments') value = fields.evidence_ref;
    else if (name === 'sponsor_contract_years') value = fields.signed_evidence_ref;
    return id && typeof value === 'string' ? [{ id, value }] : [];
  });
  for (const { value } of [...sources].sort((a, b) => compareText(a.id, b.id))) {
    const ref = seedRef.exec(value)?.[2];
    if (ref && !ids.has(ref)) bind(ids, ref, `@reference:${++refs}`);
  }
}

function uploadAliases(
  ids: Map<string, string>,
  rows: Row[],
  staff: Scope,
  bytes: Uint8Array,
  group: FixtureGroup,
  upload: Upload
) {
  bindFresh(ids, upload.listId, '@list');
  bindFresh(ids, upload.key, '@upload');
  const receipts = rows.filter(
    ({ name, fields }) =>
      name === 'membership_import_receipts' &&
      fields.list_id === upload.listId &&
      fields.operation === 'submit'
  );
  if (receipts.length === 1) bindFresh(ids, receipts[0].fields.id, '@receipt');
  const file = staff.mac('file', bytes);
  bind(ids, file, '@file-mac');
  bind(ids, group.digest, '@list-digest');
  bind(ids, submissionMac(staff, upload.key, file, [group], [null]), '@request-mac');
  for (const [index, seed] of group.rows.entries()) {
    const position = index + 1;
    const matches = rows.filter(
      ({ name, fields }) =>
        name === 'membership_import_rows' &&
        fields.list_id === upload.listId &&
        fields.source_row === position
    );
    if (matches.length === 1) bindFresh(ids, matches[0].fields.id, `@import-row:${position}`);
    bind(ids, seed.alias, `@row-alias:${position}`);
    bind(ids, seed.ref, `@row-evidence:${position}`);
  }
}

function micros(value: string) {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d:\d\d)?$/u.exec(value);
  if (!match) return Number.NaN;
  return Date.parse(match[1] + (match[3] ?? 'Z')) * 1_000 + Number((match[2] ?? '').padEnd(6, '0'));
}

function clockValue(table: Table, field: string, value: unknown, start: Clock, end: Clock) {
  if (typeof value !== 'string' || !clockFields.has(field)) return undefined;
  let kind: keyof Clock;
  if (/(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) kind = 'instant';
  else kind = table === 'audit_log' ? 'utc' : 'local';
  const time = micros(value);
  if (time >= micros(start[kind]) && time <= micros(end[kind])) return time;
}

function normalizeClocks(rows: Row[], start: Clock, end: Clock) {
  const times = rows.flatMap(({ name, fields }) =>
    Object.entries(fields).flatMap(([key, value]) => {
      const time = clockValue(name, key, value, start, end);
      return time === undefined ? [] : [time];
    })
  );
  const ranks = new Map(
    [...new Set(times)].sort((a, b) => a - b).map((time, i) => [time, `@clock:${i}`])
  );
  return (row: Row, key: string, value: unknown) => {
    const time = clockValue(row.name, key, value, start, end);
    return time === undefined ? undefined : ranks.get(time);
  };
}

function normalize(value: unknown, ids: Map<string, string>): unknown {
  if (Array.isArray(value)) return value.map(item => normalize(item, ids));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => compareText(a, b))
        .map(([key, item]) => [key, normalize(item, ids)])
    );
  if (typeof value !== 'string') return value;
  const exact = ids.get(value);
  if (exact !== undefined) return exact;
  const emailId = value.endsWith('@example.test') ? ids.get(value.slice(0, -13)) : undefined;
  if (emailId !== undefined) return `@email:${emailId}`;
  const match = seedRef.exec(value);
  const ref = match && ids.get(match[2]);
  if (ref) return `@ref:${match[1]}:${ref}`;
  return value.startsWith('@') ? `@literal:${value}` : value;
}

function committedUpload(rows: Row[], upload?: Upload) {
  return new Set(
    upload
      ? rows.filter(
          ({ name, fields }) =>
            (name === 'membership_import_lists' && fields.id === upload.listId) ||
            (name === 'membership_import_receipts' && fields.list_id === upload.listId) ||
            (name === 'audit_log' && fields.entity_id === upload.listId)
        )
      : []
  );
}

/** Read committed rows from the existing observer before any scheduled changes or request. */
export async function sampleFixture(db: DisposableClient) {
  const start = await clock(db);
  return async (
    base: FixtureActors,
    staff: Scope,
    bytes: Uint8Array,
    group: FixtureGroup,
    upload?: Upload
  ) => {
    const rows = await tableRows(db, base.s.tenant);
    const end = await clock(db);
    const ids = aliases(base, rows);
    if (upload) uploadAliases(ids, rows, staff, bytes, group, upload);
    // Seed statements may share a transaction clock after batching. Preserve their row-local
    // timestamp relationships and the shared submission clock across the upload, receipt and audit.
    const linked = committedUpload(rows, upload);
    const uploadClock = normalizeClocks([...linked], start, end);
    const canonical = rows
      .map(row => {
        const at = linked.has(row) ? uploadClock : normalizeClocks([row], start, end);
        const fields = Object.entries(row.fields).sort(([a], [b]) => compareText(a, b));
        return JSON.stringify([
          row.name,
          fields.map(([key, value]) => [key, at(row, key, value) ?? normalize(value, ids)]),
        ]);
      })
      .sort(compareText);
    const counts = Object.fromEntries(tables.map(name => [name, 0]));
    for (const row of rows) counts[row.name] += 1;
    const fingerprint = createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
    recordFixture({ fingerprint, tables: counts });
  };
}
