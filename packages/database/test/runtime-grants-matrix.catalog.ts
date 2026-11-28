import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { quoteIdentifier as ident } from './rls-test-connection';

export type Value = string | number | boolean | null | Value[] | { [key: string]: Value };
export type Data = Record<string, Value>;
export type Query = Pick<postgres.Sql, 'unsafe'>;

type Column = {
  name: string;
  type: string;
  required: boolean;
  generated: boolean;
  enumValues: string[];
};

type Reference = { parent: string; source: string[]; target: string[]; initiallyDeferred: boolean };
export type Relation = {
  name: string;
  rls: boolean;
  columns: Column[];
  keys: string[][];
  references: Reference[];
};

export const table = (name: string) => `public.${ident(name)}`;

export async function readCatalog(owner: postgres.Sql) {
  const relations = await owner<Relation[]>`
    select c.relname as name, c.relrowsecurity as rls,
      to_jsonb(array(select jsonb_build_object(
        'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod),
        'required', a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = '',
        'generated', a.attgenerated <> '' or a.attidentity = 'a',
        'enumValues', array(select e.enumlabel from pg_enum e
                            where e.enumtypid = a.atttypid order by e.enumsortorder)
      ) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      order by a.attnum)) as "columns",
      to_jsonb(array(select to_jsonb(array(
        select a.attname from unnest(i.indkey) with ordinality as k(number, position)
        join pg_attribute a on a.attrelid = c.oid and a.attnum = k.number
        where k.position <= i.indnkeyatts order by k.position
      )) from pg_index i where i.indrelid = c.oid and i.indisunique and i.indisvalid
        and i.indpred is null and i.indexprs is null
        order by i.indisprimary desc, i.indnkeyatts, i.indexrelid)) as keys,
      to_jsonb(array(select jsonb_build_object(
        'parent', p.relname,
        'initiallyDeferred', f.condeferred,
        'source', array(select a.attname from unnest(f.conkey) with ordinality k(number, position)
                        join pg_attribute a on a.attrelid = c.oid and a.attnum = k.number
                        order by k.position),
        'target', array(select a.attname from unnest(f.confkey) with ordinality k(number, position)
                        join pg_attribute a on a.attrelid = p.oid and a.attnum = k.number
                        order by k.position)
      ) from pg_constraint f join pg_class p on p.oid = f.confrelid
      where f.conrelid = c.oid and f.contype = 'f' and p.relnamespace = n.oid
      order by cardinality(f.conkey) desc, f.conname)) as "references"
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v')`;
  return new Map(relations.map(relation => [relation.name, relation]));
}

export function tenantScoped(relation: Relation, relations: Map<string, Relation>) {
  const scoped = (item: Relation) =>
    item.columns.some(column => ['tenant_id', 'access_tenant_id'].includes(column.name));
  return (
    scoped(relation) ||
    (relation.rls && relation.references.some(fk => scoped(relations.get(fk.parent)!)))
  );
}

function sampleText({ name, type }: Column, token: string) {
  if (name === 'email') return `${token}@example.test`;
  if (name === 'country_code') return 'MK';
  if (name === 'currency_code' || name === 'currency') return 'EUR';
  const limit = /\((\d+)\)$/u.exec(type);
  return limit ? token.slice(-Number(limit[1])) : token;
}

export function sample(column: Column, serial: number): Value {
  const { name, type, enumValues } = column;
  const token = `matrix-${randomUUID()}`;
  if (enumValues.length) return enumValues[0];
  if (type.endsWith('[]')) return [];
  if (type === 'jsonb' || type === 'json') return {};
  if (type === 'uuid') return randomUUID();
  if (type === 'boolean') return false;
  if (type === 'date') return '2024-01-01';
  if (type.startsWith('timestamp')) return '2024-01-01T12:00:00';
  if (/int|numeric|real|double precision/u.test(type)) return serial;
  if (/text|character|varchar/u.test(type)) return sampleText(column, token);
  throw new FixtureUnavailable(`no catalog sample for ${name} (${type})`);
}

export class FixtureUnavailable extends Error {}

// The parameters are already serialized. Bind them as text so postgres.js does not encode
// them again as JSON strings when it learns the parameter types from PostgreSQL.
const record = (name: string, parameter = 1) =>
  `jsonb_populate_record(null::${table(name)}, $${parameter}::text::jsonb)`;

export function rowPredicate(name: string, columns: string[], parameter = 1) {
  assert.ok(columns.length, `${name} requires a row predicate`);
  return columns
    .map(
      column =>
        `target.${ident(column)} is not distinct from (${record(name, parameter)}).${ident(column)}`
    )
    .join(' and ');
}

export function insertRow(sql: Query, name: string, values: Data) {
  const columns = Object.keys(values).map(ident).join(', ');
  return sql.unsafe(
    columns
      ? `insert into ${table(name)} (${columns}) select ${columns} from ${record(name)}`
      : `insert into ${table(name)} default values`,
    columns ? [JSON.stringify(values)] : []
  );
}

export async function snapshot(owner: Query, name: string) {
  const rows = await owner.unsafe<{ value: Data }[]>(
    `select to_jsonb(target) as value from ${table(name)} as target order by to_jsonb(target)`
  );
  return rows.map(row => row.value);
}

export async function locate(owner: Query, name: string, values: Data) {
  const rows = await owner.unsafe<{ value: Data }[]>(
    `select to_jsonb(target) as value from ${table(name)} as target
      where ${rowPredicate(name, Object.keys(values))} limit 2`,
    [JSON.stringify(values)]
  );
  return rows.map(row => row.value);
}

export function updateRow(sql: Query, name: string, key: Data, changes: Data) {
  const assignments = Object.keys(changes)
    .map(column => `${ident(column)} = (${record(name, 2)}).${ident(column)}`)
    .join(', ');
  return sql.unsafe(
    `update ${table(name)} as target set ${assignments}
      where ${rowPredicate(name, Object.keys(key))}`,
    [JSON.stringify(key), JSON.stringify(changes)]
  );
}
