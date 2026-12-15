import { createHmac } from 'node:crypto';
import type { MigrationExecutionSql as Session } from '../migration-execution-contracts';
import { runSequentially } from '../release-sponsor-sequence';
import { ResetFault, refuse, seal } from './contract';

export type ProvenanceTable = Readonly<{ schema: string; name: string }>;
type Counts = Map<string, number>;
type Aggregate = Readonly<{ count: number; keySeal: string; rowSeal: string; keyed: boolean }>;
type Inventory = { keys: Counts; rows: Counts; context: string };
const inventories = new WeakMap<Aggregate, Inventory>();

function increment(counts: Counts, digest: string) {
  counts.set(digest, (counts.get(digest) ?? 0) + 1);
}

function ordered(counts: Counts) {
  return [...counts].sort(([a], [b]) => {
    if (a < b) return -1;
    return a === b ? 0 : 1;
  });
}

type Column = { name: string; type: string; key_position: number | null };

async function readColumns(sql: Session, { schema, name }: ProvenanceTable) {
  const [visible] = await sql<{ allowed: boolean }[]>`
    SELECT c.relkind = 'r' AND NOT pg_catalog.row_security_active(c.oid)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i WHERE c.oid IN (i.inhrelid,i.inhparent))
      AND pg_catalog.current_setting('row_security') = 'off' AS allowed
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schema} AND c.relname = ${name}`;
  if (visible?.allowed !== true) refuse('VISIBILITY_REFUSED');
  return sql<Column[]>`
    SELECT a.attname AS name, pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,
      k.position::int AS key_position
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    LEFT JOIN pg_catalog.pg_index i ON i.indrelid = c.oid AND i.indisprimary AND i.indisvalid
    LEFT JOIN LATERAL pg_catalog.unnest(i.indkey) WITH ORDINALITY AS k(attnum,position)
      ON k.attnum = a.attnum AND k.position <= i.indnkeyatts
    WHERE n.nspname = ${schema} AND c.relname = ${name}
      AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum`;
}

async function canonicalSettings(sql: Session) {
  await sql`SET LOCAL search_path = pg_catalog`;
  await sql`SET LOCAL TIME ZONE 'UTC'`;
  await sql`SET LOCAL DateStyle = 'ISO, YMD'`;
  await sql`SET LOCAL IntervalStyle = 'iso_8601'`;
  await sql`SET LOCAL bytea_output = 'hex'`;
  await sql`SET LOCAL extra_float_digits = 3`;
}

async function fingerprintTable(sql: Session, table: ProvenanceTable, secret: Uint8Array) {
  const columns = await readColumns(sql, table);
  const keyed = columns.filter(column => column.key_position !== null);
  keyed.sort((a, b) => a.key_position! - b.key_position!);
  const keyColumns = keyed.map(c => c.name);
  const shape = seal([
    table.schema,
    table.name,
    columns.map(({ name, type, key_position }) => [name, type, key_position]),
  ]);
  const keys: Counts = new Map();
  const rows: Counts = new Map();
  const digest = (domain: string, value: string) =>
    createHmac('sha256', secret)
      .update(JSON.stringify([shape, domain, value]))
      .digest('hex');

  // PostgreSQL composite text distinguishes SQL NULL from empty strings and escapes field
  // boundaries. The shape binds the PostgreSQL types and primary-key positions independently.
  const key = keyColumns.length ? sql(keyColumns) : sql`a1_row.*`;
  const values = await sql<{ identity: string; state: string }[]>`
    SELECT ROW(${key})::text AS identity, ROW(a1_row.*)::text AS state
    FROM ONLY ${sql(table.schema)}.${sql(table.name)} AS a1_row`;
  for (const row of values) {
    increment(keys, digest('key', row.identity));
    increment(rows, digest('row', row.state));
  }
  const summary: Aggregate = Object.freeze({
    keyed: keyColumns.length > 0,
    count: values.length,
    keySeal: digest('key-set', JSON.stringify(ordered(keys))),
    rowSeal: digest('row-set', JSON.stringify(ordered(rows))),
  });
  inventories.set(summary, { keys, rows, context: digest('context', '') });
  return summary;
}

/** Capture in a full-visibility transaction. Only aggregates leave this module. */
export async function readResetProvenance(
  sql: Session,
  tables: readonly ProvenanceTable[],
  secret: Uint8Array
) {
  if (secret.byteLength < 32) refuse('VISIBILITY_REFUSED');
  try {
    await canonicalSettings(sql);
    const summaries: Aggregate[] = [];
    await runSequentially(tables, async table => {
      summaries.push(await fingerprintTable(sql, table, secret));
    });
    return Object.freeze({ tables: Object.freeze(summaries), seal: seal(summaries) });
  } catch (error) {
    if (error instanceof ResetFault) throw error;
    if (error && typeof error === 'object' && 'code' in error && error.code === '42501')
      refuse('PROVENANCE_PRIVILEGE_DENIED');
    refuse('PROVENANCE_READ_FAILED');
  }
}

function overlap(a: Counts, b: Counts) {
  let total = 0;
  for (const [digest, count] of a) total += Math.min(count, b.get(digest) ?? 0);
  return total;
}

export function compareResetProvenance(reference: Aggregate, observed: Aggregate) {
  const before = inventories.get(reference);
  const after = inventories.get(observed);
  if (!before || !after || before.context !== after.context)
    return { status: 'INCOMPARABLE' } as const;
  const keys = overlap(before.keys, after.keys);
  const rows = overlap(before.rows, after.rows);
  return {
    status: rows === reference.count && rows === observed.count ? 'MATCH' : 'DIFFERENT',
    missing: reference.count - keys,
    extra: observed.count - keys,
    changed: keys - rows,
    matchingRows: rows,
  } as const;
}
