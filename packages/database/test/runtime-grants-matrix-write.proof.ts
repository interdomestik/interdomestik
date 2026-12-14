import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { runSequentially } from './in-order';
import {
  type Data,
  type Query,
  type Relation,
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
import { asTenant } from './runtime-grants-restricted.proof';

export type Known = { row: Data; scope: Scope; actor?: Actor };
export type Factory = ReturnType<typeof createRowFactory>;

export const denied = { code: '42501' };
const guarded = { code: '23514' };

export function rowKey(relation: Relation, row: Data, selectable: string[]) {
  const key = relation.keys.find(columns =>
    columns.every(column => selectable.includes(column) && row[column] !== null)
  );
  return pick(row, key ?? selectable);
}

export function scoped<T>(
  login: postgres.Sql,
  principal: Pick<Known, 'scope' | 'actor'>,
  work: (tx: postgres.TransactionSql) => Promise<T>,
  tenant: string | null = principal.scope.tenant
) {
  // Keep the known principal fixed so actor policies cannot mask a tenant leak.
  return asTenant(login, tenant, work, tenant, principal.actor ?? principal.scope.actor);
}

export async function fixtureRow(owner: Query, fixture: Fixture) {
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

export function rowsExcept(rows: Data[], excluded: Data) {
  const encoded = JSON.stringify(excluded);
  return rows.filter(row => JSON.stringify(row) !== encoded);
}

// The SECURITY INVOKER sale trigger inserts the only legal charge. Probe the
// exact same direct INSERT under all three scopes after that positive control.
// Only the home tenant may reach the unique index. RLS must reject the other
// two before the index can disclose that a charge exists.
async function proveChargeScope(
  login: postgres.Sql,
  principal: Pick<Known, 'scope' | 'actor'>,
  fixture: Fixture,
  foreign: Scope
) {
  const { name, values } = fixture.target;
  assert.equal(name, 'membership_ledger_entries');
  const insert = (tenant: string | null) =>
    scoped(login, principal, tx => insertRow(tx, name, values), tenant);
  await assert.rejects(insert(principal.scope.tenant), {
    code: '23505',
    constraint_name: 'membership_ledger_entries_charge_uq',
  });
  const rls = { ...denied, message: /row-level security/u };
  await assert.rejects(insert(null), rls, 'charge INSERT with absent tenant');
  await assert.rejects(insert(foreign.tenant), rls, 'charge INSERT with wrong tenant');
}

export async function proveInsert(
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
        await runSequentially(fixture.before ?? [], async row => {
          await insertRow(tx, row.name, row.values);
        });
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
        const scopes = [
          ['absent', ''],
          ['wrong', other.tenant],
        ] as const;
        await runSequentially(scopes, async ([label, tenant]) => {
          await assert.rejects(
            tx.savepoint(async sp => {
              await sp`select set_config('app.current_tenant_id', ${tenant}, true),
              set_config('app.current_access_tenant_id', ${tenant}, true)`;
              await insertRow(sp, name, fixture.target.values);
            }),
            fixture.insertDenial ?? { ...denied, message: /row-level security/u },
            `${name} INSERT with ${label} tenant`
          );
        });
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
  if (fixture.triggered) await proveChargeScope(login, principal, fixture, other);
  else assert.equal(count, 1, `${name} INSERT affected rows`);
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

export async function proveUpdate(
  owner: postgres.Sql,
  login: postgres.Sql,
  relation: Relation,
  { granted, selectable }: { granted: string[]; selectable: string[] },
  known: Known,
  other: Known,
  factory: Factory
) {
  const name = relation.name;
  const key = rowKey(relation, known.row, selectable);
  const lockOnly = granted.length === 1 && granted[0] === 'id';
  if (lockOnly || (name === 'claim_transition_evidence' && granted.includes('id'))) {
    const baseline = await snapshot(owner, name);
    const where = rowPredicate(name, Object.keys(key));
    const probes = [
      [known.scope.tenant, where, [JSON.stringify(key)]],
      [null, where, [JSON.stringify(key)]],
      [other.scope.tenant, where, [JSON.stringify(key)]],
      [known.scope.tenant, 'false', []],
    ] as const;
    await runSequentially(probes, async ([tenant, predicate, params]) => {
      const update = scoped(
        login,
        known,
        tx =>
          tx.unsafe(`update ${table(name)} target set id = null where ${predicate}`, [...params]),
        tenant
      );
      // Unlike the statement-level guards, the membership sale guard fires only for visible rows.
      if (name === 'membership_sales' && (tenant !== known.scope.tenant || predicate === 'false')) {
        assert.equal((await update).count, 0, `${name} out-of-scope UPDATE(id)`);
      } else {
        const error =
          name === 'membership_sales'
            ? { ...guarded, constraint_name: 'membership_sales_void_state_guard' }
            : guarded;
        await assert.rejects(update, error, `${name} guarded UPDATE(id)`);
      }
      assert.deepEqual(
        await snapshot(owner, name),
        baseline,
        `${name} guarded UPDATE(id) persisted state`
      );
    });
    if (lockOnly) return;
  }

  const updates = await withFixtureOwner(owner, known.scope, known.actor, tx =>
    changesFor(tx, relation, known.row, known.scope, granted, factory)
  );
  await runSequentially(updates, async ({ changes, serverTimestamp }) => {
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
    const scopes = [
      ['absent', null],
      ['wrong', other.scope.tenant],
    ] as const;
    await runSequentially(scopes, async ([scopeLabel, tenant]) => {
      const result = await scoped(login, known, tx => updateRow(tx, name, key, changes), tenant);
      assert.equal(result.count, 0, `${label} with ${scopeLabel} tenant`);
      assert.deepEqual(
        await snapshot(owner, name),
        baseline,
        `${label} with ${scopeLabel} tenant persisted state`
      );
    });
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
  });
}
