import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { runSequentially } from './in-order';
import { quoteIdentifier as ident } from './rls-test-connection';
import {
  type Data,
  type Query,
  type Relation,
  type Value,
  locate,
  rowPredicate,
  snapshot,
  table,
} from './runtime-grants-matrix.catalog';
import {
  type Fixture,
  type Scope,
  withFixtureOwner,
  writeFixture,
} from './runtime-grants-matrix-fixture';
import {
  type Factory,
  type Known,
  denied,
  fixtureRow,
  proveInsert,
  proveUpdate,
  rowKey,
  rowsExcept,
  scoped,
} from './runtime-grants-matrix-write.proof';
import type { runtimeGrantRelations } from './runtime-grants.manifest';

type Grants = NonNullable<ReturnType<typeof runtimeGrantRelations.get>>;

const strengths = ['FOR UPDATE', 'FOR NO KEY UPDATE', 'FOR SHARE', 'FOR KEY SHARE'];

function grantedColumns(relation: Relation, grant: Grants[string] | undefined) {
  return grant === '*' ? relation.columns.map(column => column.name) : (grant ?? []);
}

function selectKnown(tx: Query, name: string, key: Data, projection: string[], lock = '') {
  const columns = projection.map(column => `target.${ident(column)}`).join(', ');
  return tx.unsafe<{ value: Value[] }[]>(
    `select jsonb_build_array(${columns}) as value from ${table(name)} as target
     where ${rowPredicate(name, Object.keys(key))} ${lock}`,
    [JSON.stringify(key)]
  );
}

function deleteKnown(tx: Query, name: string, key: Data) {
  return tx.unsafe(
    `delete from ${table(name)} as target where ${rowPredicate(name, Object.keys(key))}`,
    [JSON.stringify(key)]
  );
}

function prepareFixture(owner: postgres.Sql, scope: Scope, relation: Relation, factory: Factory) {
  return withFixtureOwner(owner, scope, undefined, tx => factory.prepare(tx, relation.name, scope));
}

async function proveRead(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  projection: string[],
  known: Known,
  other: Known,
  lock = ''
) {
  const name = relation.name;
  const key = rowKey(relation, known.row, projection);
  const baseline = await snapshot(owner, name);
  const scopes = [
    ['correct', known.scope.tenant],
    ['absent', null],
    ['wrong', other.scope.tenant],
  ] as const;
  await runSequentially(scopes, async ([label, tenant]) => {
    const rows = await scoped(
      login,
      known,
      tx => selectKnown(tx, name, key, projection, lock),
      tenant
    );
    const expected = label === 'correct' ? [projection.map(column => known.row[column])] : [];
    assert.deepEqual(
      rows.map(row => row.value),
      expected,
      `${name} SELECT ${lock} with ${label} tenant`
    );
    assert.deepEqual(
      await snapshot(owner, name),
      baseline,
      `${name} SELECT ${lock} persisted state`
    );
  });
}

async function proveAclDenials(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  grants: Grants,
  known: Known,
  selectable: string[]
) {
  const name = relation.name;
  const key = selectable.length ? rowKey(relation, known.row, selectable) : {};
  const where = selectable.length ? rowPredicate(name, Object.keys(key)) : 'false';
  const params = selectable.length ? [JSON.stringify(key)] : [];
  const baseline = await snapshot(owner, name);
  const probes: [string, string, string[]][] = [];
  for (const column of relation.columns) {
    const identifier = ident(column.name);
    if (!selectable.includes(column.name)) {
      probes.push([
        `SELECT(${column.name})`,
        `select target.${identifier} from ${table(name)} target where ${where}`,
        params,
      ]);
    }
    if (!grantedColumns(relation, grants.INSERT).includes(column.name) && !column.generated) {
      probes.push([
        `INSERT(${column.name})`,
        `insert into ${table(name)} (${identifier}) values (null)`,
        [],
      ]);
    }
    if (!grantedColumns(relation, grants.UPDATE).includes(column.name) && !column.generated) {
      probes.push([
        `UPDATE(${column.name})`,
        `update ${table(name)} target set ${identifier} = null where ${where}`,
        params,
      ]);
    }
  }
  if (!grants.DELETE)
    probes.push(['DELETE', `delete from ${table(name)} target where ${where}`, params]);
  probes.push(['TRUNCATE', `truncate ${table(name)}`, []]);
  await runSequentially(probes, async ([operation, statement, parameters]) => {
    await assert.rejects(
      scoped(login, known, tx => tx.unsafe(statement, parameters)),
      denied,
      `${name} non-granted ${operation}`
    );
    assert.deepEqual(
      await snapshot(owner, name),
      baseline,
      `${name} non-granted ${operation} persisted state`
    );
  });
}

async function proveDelete(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  selectable: string[],
  known: Known,
  other: Known
) {
  const name = relation.name;
  const key = rowKey(relation, known.row, selectable);
  const baseline = await snapshot(owner, name);
  const scopes = [
    ['absent', null],
    ['wrong', other.scope.tenant],
    ['correct', known.scope.tenant],
  ] as const;
  await runSequentially(scopes, async ([label, tenant]) => {
    const result = await scoped(login, known, tx => deleteKnown(tx, name, key), tenant);
    assert.equal(result.count, label === 'correct' ? 1 : 0, `${name} DELETE with ${label} tenant`);
    assert.deepEqual(
      await snapshot(owner, name),
      label === 'correct' ? rowsExcept(baseline, known.row) : baseline,
      `${name} DELETE with ${label} tenant persisted state`
    );
  });
}

export async function exerciseRelation(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  grants: Grants,
  [home, foreign]: [Scope, Scope],
  factory: Factory
) {
  const name = relation.name;
  const homeFixture = await prepareFixture(owner, home, relation, factory);
  const foreignFixture = await prepareFixture(owner, foreign, relation, factory);
  const seed = (scope: Scope, fixture: Fixture) =>
    withFixtureOwner(owner, scope, fixture.actor, tx => writeFixture(tx, fixture));
  await seed(foreign, foreignFixture);
  const foreignKnown = {
    scope: foreign,
    actor: foreignFixture.actor,
    row: await fixtureRow(owner, foreignFixture),
  };
  const row = grants.INSERT
    ? await proveInsert(owner, login, relation, homeFixture, home, foreign)
    : await seed(home, homeFixture).then(() => fixtureRow(owner, homeFixture));
  const homeKnown = { scope: home, actor: homeFixture.actor, row };
  const projection = grantedColumns(relation, grants.SELECT);
  if (projection.length) {
    await proveRead(owner, login, relation, projection, homeKnown, foreignKnown);
    await proveRead(owner, login, relation, projection, foreignKnown, homeKnown);
    // All strengths share the same PostgreSQL ACL requirements. Test each on
    // relations that have both privileges so a new caller needs no test allowlist.
    if (grants.UPDATE) {
      await runSequentially(strengths, lock =>
        proveRead(owner, login, relation, projection, homeKnown, foreignKnown, lock)
      );
    }
  }
  await proveAclDenials(owner, login, relation, grants, homeKnown, projection);
  // The chosen updates leave the key stable. Use the latest row for the delete readback.
  if (grants.UPDATE) {
    await proveUpdate(
      owner,
      login,
      relation,
      { granted: grantedColumns(relation, grants.UPDATE), selectable: projection },
      homeKnown,
      foreignKnown,
      factory
    );
  }
  if (grants.DELETE) {
    const key = rowKey(relation, homeKnown.row, projection);
    const [latest] = await locate(owner, name, key);
    await proveDelete(
      owner,
      login,
      relation,
      projection,
      { ...homeKnown, row: latest },
      foreignKnown
    );
  }
  if (grants.INSERT && homeFixture.triggered) {
    return 'direct INSERT has no home-tenant control: the sale trigger already created its unique charge';
  }
}
