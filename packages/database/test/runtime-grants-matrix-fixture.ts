import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { runSequentially } from './in-order';
import { asTenant } from './runtime-grants-restricted.proof';
import {
  type Data,
  type Query,
  type Relation,
  FixtureUnavailable,
  insertRow,
  locate,
  sample,
} from './runtime-grants-matrix.catalog';
import { fixtureOverrides } from './runtime-grants-matrix-overrides';

export type Actor = { id: string; role: string };
export type Scope = { tenant: string; actor: Actor };
export type Insert = { name: string; values: Data };
export type Fixture = {
  target: Insert;
  actor?: Actor;
  before?: Insert[];
  after?: Insert[];
  // A triggered insert has no direct SQL statement for its target.
  triggered?: true;
  // Allows stable lookup when a server-generated key is omitted or replaced.
  identity?: string[];
  serverColumns?: string[];
  insertDenial?: { code: string; constraint_name?: string; message?: RegExp };
};

export type FixtureContext = {
  tx: postgres.TransactionSql;
  scope: Scope;
  values: Data;
  parent: (name: string, values?: Data, reuse?: boolean) => Promise<Data>;
};

export async function writeFixture(tx: Query, fixture: Fixture) {
  let count = 0;
  const writeCompanion = async (row: Insert) => {
    await insertRow(tx, row.name, row.values);
  };
  await runSequentially(fixture.before ?? [], writeCompanion);
  if (!fixture.triggered) {
    count = (await insertRow(tx, fixture.target.name, fixture.target.values)).count;
  }
  await runSequentially(fixture.after ?? [], writeCompanion);
  return count;
}

export function withFixtureOwner<T>(
  owner: postgres.Sql,
  scope: Scope,
  actor: Actor | undefined,
  work: (tx: postgres.TransactionSql) => Promise<T>
) {
  // The scratch owner connection with BYPASSRLS also sees relations with FORCE RLS.
  // Set genuine scope for the invoker triggers that inspect transaction settings.
  return asTenant(owner, scope.tenant, work, scope.tenant, actor ?? scope.actor);
}

export function createRowFactory(relations: Map<string, Relation>) {
  let serial = 0;

  async function prepare(
    tx: postgres.TransactionSql,
    name: string,
    scope: Scope,
    supplied: Data = {},
    path: string[] = []
  ): Promise<Fixture> {
    if (path.includes(name)) {
      throw new FixtureUnavailable(`required parent cycle: ${[...path, name].join(' → ')}`);
    }
    const relation = relations.get(name);
    assert.ok(relation, name);
    const { columns } = relation;
    const values: Data = { ...supplied };
    for (const column of columns) {
      if (column.name === 'tenant_id' || column.name === 'access_tenant_id') {
        values[column.name] ??= scope.tenant;
      }
    }
    const rowNumber = ++serial;
    async function parent(parentName: string, fields: Data = {}, reuse = false) {
      if (reuse) {
        const match = await locate(tx, parentName, fields);
        if (match.length > 1) {
          throw new FixtureUnavailable(`${parentName} parent key is ambiguous`);
        }
        if (match.length) return match[0];
      }
      const plan = await prepare(tx, parentName, scope, fields, [...path, name]);
      // Parent fixtures are needed in the same transaction as the owner's setup.
      if (plan.actor && plan.actor.id !== scope.actor.id) {
        throw new FixtureUnavailable(`${parentName} parent needs its own actor context`);
      }
      await writeFixture(tx, plan);
      const match = await locate(tx, parentName, fixtureIdentity(plan));
      assert.equal(match.length, 1, `owner created one ${parentName} parent`);
      return match[0];
    }

    const context: FixtureContext = { tx, scope, values, parent };
    const details = await fixtureOverrides[name]?.(context);
    async function resolveReference(fk: Relation['references'][number]) {
      // A nullable member left unset makes a MATCH SIMPLE foreign key inactive.
      const active = fk.source.every(key => {
        const column = columns.find(item => item.name === key)!;
        return values[key] === undefined ? column.required : values[key] !== null;
      });
      if (!active) return;
      const requested: Data = {};
      for (const [index, key] of fk.source.entries()) {
        if (values[key] !== undefined) requested[fk.target[index]] = values[key];
      }
      const reuse =
        Object.keys(requested).length === fk.target.length ||
        Object.keys(requested).some(key => !['tenant_id', 'access_tenant_id'].includes(key));
      const companions = [
        ...(details?.before ?? []),
        ...(fk.initiallyDeferred ? (details?.after ?? []) : []),
      ];
      const companion = companions.find(
        row =>
          row.name === fk.parent &&
          Object.entries(requested).every(([key, value]) => row.values[key] === value) &&
          fk.target.every(key => Object.hasOwn(row.values, key))
      );
      const resolved = companion?.values ?? (await parent(fk.parent, requested, reuse));
      for (const [index, key] of fk.source.entries()) values[key] = resolved[fk.target[index]];
    }
    await runSequentially(relation.references, resolveReference);
    for (const column of columns) {
      if (column.required && values[column.name] === undefined) {
        values[column.name] = sample(column, rowNumber);
      }
    }
    return { target: { name, values }, ...details };
  }

  return { prepare };
}

export function fixtureIdentity(fixture: Fixture): Data {
  const { values } = fixture.target;
  const columns = fixture.identity ?? (values.id ? ['id'] : Object.keys(values));
  return Object.fromEntries(
    columns.map(column => {
      assert.ok(Object.hasOwn(values, column), `fixture identity is missing ${column}`);
      return [column, values[column]];
    })
  );
}
