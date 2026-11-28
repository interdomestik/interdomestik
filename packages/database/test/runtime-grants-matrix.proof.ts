import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { quoteIdentifier as ident } from './rls-test-connection';
import {
  type Data,
  type Query,
  type Relation,
  type Value,
  insertRow,
  locate,
  rowPredicate,
  snapshot,
  table,
  updateRow,
} from './runtime-grants-matrix.catalog';
import {
  type Actor,
  type Fixture,
  type Scope,
  type createRowFactory,
  fixtureIdentity,
  withFixtureOwner,
  writeFixture,
} from './runtime-grants-matrix-fixture';
import { pick } from './runtime-grants-matrix-overrides';
import { changesFor } from './runtime-grants-matrix-updates';
import type { runtimeGrantRelations } from './runtime-grants.manifest';
import { asTenant } from './runtime-grants-restricted.proof';

type Grants = NonNullable<ReturnType<typeof runtimeGrantRelations.get>>;
type Known = { row: Data; scope: Scope; actor?: Actor };
type Factory = ReturnType<typeof createRowFactory>;

const denied = { code: '42501' };
const guarded = { code: '23514' };
const strengths = ['FOR UPDATE', 'FOR NO KEY UPDATE', 'FOR SHARE', 'FOR KEY SHARE'];

function grantedColumns(relation: Relation, grant: Grants[string] | undefined) {
  return grant === '*' ? relation.columns.map(column => column.name) : (grant ?? []);
}

function rowKey(relation: Relation, row: Data, selectable: string[]) {
  const key = relation.keys.find(columns =>
    columns.every(column => selectable.includes(column) && row[column] !== null)
  );
  return pick(row, key ?? selectable);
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

function scoped<T>(
  login: postgres.Sql,
  principal: Pick<Known, 'scope' | 'actor'>,
  work: (tx: postgres.TransactionSql) => Promise<T>,
  tenant: string | null = principal.scope.tenant
) {
  // Keep the known principal fixed so actor policies cannot mask a tenant leak.
  return asTenant(login, tenant, work, tenant, principal.actor ?? principal.scope.actor);
}

async function prepareFixture(
  owner: postgres.Sql,
  scope: Scope,
  relation: Relation,
  factory: Factory
) {
  return withFixtureOwner(owner, scope, undefined, tx => factory.prepare(tx, relation.name, scope));
}

async function fixtureRow(owner: Query, fixture: Fixture) {
  const rows = await locate(owner, fixture.target.name, fixtureIdentity(fixture));
  assert.equal(rows.length, 1, `${fixture.target.name} fixture must identify one row`);
  return rows[0];
}

// Exercise constraints, including deferred constraints, before counting a fixture as available.
async function rehearse<T>(
  owner: postgres.Sql,
  scope: Scope,
  actor: Actor | undefined,
  work: (tx: postgres.TransactionSql) => Promise<T>
) {
  const rollback = new Error('roll back owner fixture rehearsal');
  let result: T | undefined;
  await assert.rejects(
    withFixtureOwner(owner, scope, actor, async tx => {
      result = await work(tx);
      await tx`set constraints all immediate`;
      throw rollback;
    }),
    (error: unknown) => {
      if (error === rollback) return true;
      throw error;
    }
  );
  assert.ok(result !== undefined);
  return result;
}

function rowsExcept(rows: Data[], excluded: Data) {
  const encoded = JSON.stringify(excluded);
  return rows.filter(row => JSON.stringify(row) !== encoded);
}

async function proveInsert(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  fixture: Fixture,
  home: Scope,
  other: Scope
): Promise<Data> {
  const name = relation.name;
  const identity = fixtureIdentity(fixture);
  const baseline = await snapshot(owner, name);
  assert.deepEqual(await locate(owner, name, identity), [], `${name} candidate starts absent`);
  const expected = await rehearse(owner, home, fixture.actor, async tx => {
    await writeFixture(tx, fixture);
    return fixtureRow(tx, fixture);
  });
  const principal = { scope: home, actor: fixture.actor };
  if (!fixture.triggered) {
    const rollback = new Error('roll back restricted INSERT probes');
    await assert.rejects(
      scoped(login, principal, async tx => {
        // Some companions must precede the target but cannot commit without it.
        // Put them before the savepoints so every probe sees the same rows.
        for (const row of fixture.before ?? []) await insertRow(tx, row.name, row.values);
        await assert.rejects(
          tx.savepoint(async sp => {
            const count = await writeFixture(sp, { ...fixture, before: undefined });
            assert.equal(count, 1, `${name} home-tenant INSERT control`);
            await sp`set constraints all immediate`;
            throw rollback;
          }),
          (error: unknown) => {
            if (error === rollback) return true;
            throw error;
          }
        );
        for (const [label, tenant] of [
          ['absent', ''],
          ['wrong', other.tenant],
        ] as const) {
          await assert.rejects(
            tx.savepoint(async sp => {
              await sp`select set_config('app.current_tenant_id', ${tenant}, true),
              set_config('app.current_access_tenant_id', ${tenant}, true)`;
              await insertRow(sp, name, fixture.target.values);
            }),
            fixture.insertDenial ?? { ...denied, message: /row-level security/u },
            `${name} INSERT with ${label} tenant`
          );
        }
        // Roll back the companions as well before the committing home-tenant proof.
        throw rollback;
      }),
      (error: unknown) => error === rollback
    );
    assert.deepEqual(
      await snapshot(owner, name),
      baseline,
      `${name} INSERT probes preserved persisted state`
    );
  }
  const count = await scoped(login, principal, tx => writeFixture(tx, fixture));
  if (!fixture.triggered) assert.equal(count, 1, `${name} INSERT affected rows`);
  const actual = await fixtureRow(owner, fixture);
  const input = Object.keys(fixture.target.values);
  const stable = input.filter(column => !fixture.serverColumns?.includes(column));
  for (const column of fixture.serverColumns ?? []) {
    assert.ok(actual[column] != null, `${name} INSERT set server column ${column}`);
  }
  assert.deepEqual(pick(actual, stable), pick(expected, stable), `${name} INSERT stored values`);
  const after = await snapshot(owner, name);
  assert.equal(after.length, baseline.length + 1, `${name} inserted one persistent row`);
  assert.deepEqual(rowsExcept(after, actual), baseline, `${name} INSERT preserved existing rows`);
  return actual;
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
  for (const [label, tenant] of [
    ['correct', known.scope.tenant],
    ['absent', null],
    ['wrong', other.scope.tenant],
  ] as const) {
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
  }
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
  for (const [operation, statement, parameters] of probes) {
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
  }
}

async function proveUpdate(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  granted: string[],
  selectable: string[],
  known: Known,
  other: Known,
  factory: Factory
) {
  const name = relation.name;
  const key = rowKey(relation, known.row, selectable);
  if (granted.length === 1 && granted[0] === 'id') {
    const baseline = await snapshot(owner, name);
    const where = rowPredicate(name, Object.keys(key));
    for (const [tenant, predicate, params] of [
      [known.scope.tenant, where, [JSON.stringify(key)]],
      [null, where, [JSON.stringify(key)]],
      [other.scope.tenant, where, [JSON.stringify(key)]],
      [known.scope.tenant, 'false', []],
    ] as const) {
      await assert.rejects(
        scoped(
          login,
          known,
          tx =>
            tx.unsafe(`update ${table(name)} target set id = null where ${predicate}`, [...params]),
          tenant
        ),
        guarded,
        `${name} guarded UPDATE(id)`
      );
      assert.deepEqual(
        await snapshot(owner, name),
        baseline,
        `${name} guarded UPDATE(id) persisted state`
      );
    }
    return;
  }

  const updates = await withFixtureOwner(owner, known.scope, known.actor, tx =>
    changesFor(tx, relation, known.row, known.scope, granted, factory)
  );
  for (const { changes, serverTimestamp } of updates) {
    const names = Object.keys(changes);
    const label = `${name} UPDATE(${names.join(', ')})`;
    assert.ok(
      names.every(column => granted.includes(column)),
      label
    );
    const [before] = await locate(owner, name, key);
    const baseline = await snapshot(owner, name);
    const expected = await rehearse(owner, known.scope, known.actor, async tx => {
      assert.equal((await updateRow(tx, name, key, changes)).count, 1, label);
      const [row] = await locate(tx, name, key);
      return row;
    });
    for (const [scopeLabel, tenant] of [
      ['absent', null],
      ['wrong', other.scope.tenant],
    ] as const) {
      const result = await scoped(login, known, tx => updateRow(tx, name, key, changes), tenant);
      assert.equal(result.count, 0, `${label} with ${scopeLabel} tenant`);
      assert.deepEqual(
        await snapshot(owner, name),
        baseline,
        `${label} with ${scopeLabel} tenant persisted state`
      );
    }
    const started = Date.now();
    const result = await scoped(login, known, tx => updateRow(tx, name, key, changes));
    assert.equal(result.count, 1, label);
    const [actual] = await locate(owner, name, key);
    const columns = Object.keys(expected).filter(column => column !== serverTimestamp);
    assert.deepEqual(pick(actual, columns), pick(expected, columns), `${label} stored values`);
    if (serverTimestamp) {
      assert.ok(
        Date.parse(String(actual[serverTimestamp])) >= started - 1000,
        `${label} server stamp`
      );
    }
    for (const column of names) {
      assert.notDeepEqual(actual[column], before[column], `${label} changes ${column}`);
    }
    const after = await snapshot(owner, name);
    assert.equal(after.length, baseline.length, label);
    assert.deepEqual(
      rowsExcept(after, actual),
      rowsExcept(baseline, before),
      `${label} preserved other rows`
    );
  }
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
  for (const [label, tenant] of [
    ['absent', null],
    ['wrong', other.scope.tenant],
    ['correct', known.scope.tenant],
  ] as const) {
    const result = await scoped(login, known, tx => deleteKnown(tx, name, key), tenant);
    assert.equal(result.count, label === 'correct' ? 1 : 0, `${name} DELETE with ${label} tenant`);
    assert.deepEqual(
      await snapshot(owner, name),
      label === 'correct' ? rowsExcept(baseline, known.row) : baseline,
      `${name} DELETE with ${label} tenant persisted state`
    );
  }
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
  const other = {
    scope: foreign,
    actor: foreignFixture.actor,
    row: await fixtureRow(owner, foreignFixture),
  };
  const row = grants.INSERT
    ? await proveInsert(owner, login, relation, homeFixture, home, foreign)
    : await seed(home, homeFixture).then(() => fixtureRow(owner, homeFixture));
  const known = { scope: home, actor: homeFixture.actor, row };
  const projection = grantedColumns(relation, grants.SELECT);
  if (projection.length) {
    await proveRead(owner, login, relation, projection, known, other);
    await proveRead(owner, login, relation, projection, other, known);
    // All strengths share the same PostgreSQL ACL requirements. Test each on
    // relations that have both privileges so a new caller needs no test allowlist.
    if (grants.UPDATE) {
      for (const lock of strengths)
        await proveRead(owner, login, relation, projection, known, other, lock);
    }
  }
  await proveAclDenials(owner, login, relation, grants, known, projection);
  // The chosen updates leave the key stable. Use the latest row for the delete readback.
  if (grants.UPDATE) {
    await proveUpdate(
      owner,
      login,
      relation,
      grantedColumns(relation, grants.UPDATE),
      projection,
      known,
      other,
      factory
    );
  }
  if (grants.DELETE) {
    const key = rowKey(relation, known.row, projection);
    const [latest] = await locate(owner, name, key);
    await proveDelete(owner, login, relation, projection, { ...known, row: latest }, other);
  }
  if (grants.INSERT && homeFixture.triggered) {
    return 'direct INSERT has no home-tenant control: the sale trigger already created its unique charge';
  }
}
