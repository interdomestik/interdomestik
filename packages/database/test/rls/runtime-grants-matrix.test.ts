import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type postgres from 'postgres';
import { withDisposableClient } from '../../src/disposable-client';
import { runSequentially } from '../in-order';
import { scratchServerMissing } from '../pg/scratch-database';
import {
  credential,
  runtime,
  seedGoldenRuntimeRows,
  withMigrationOwner,
} from '../runtime-grants-fixture';
import {
  FixtureUnavailable,
  insertRow,
  readCatalog,
  tenantScoped,
} from '../runtime-grants-matrix.catalog';
import { type Scope, createRowFactory } from '../runtime-grants-matrix-fixture';
import { exerciseRelation } from '../runtime-grants-matrix.proof';
import {
  currentRuntimeGrantRelations,
  fenceRelation,
  fenceRoutines,
  runtimeGrantRelations,
} from '../runtime-grants.manifest';
import { asTenant } from '../runtime-grants-restricted.proof';

async function proveFence(
  migrationOwner: postgres.Sql,
  admin: postgres.Sql,
  login: postgres.Sql,
  { actor, tenant }: Scope
) {
  const id = actor.id;
  const writeSession = () => admin`
    insert into public."session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
    values (${randomUUID()}, ${id}, ${randomUUID()}, now() + interval '1 hour', now(), now())`;
  const closed = async () => {
    const [row] = await migrationOwner`select public.member_sign_in_closed(${id}) as closed`;
    return row.closed;
  };
  assert.equal(await closed(), false);
  assert.equal((await writeSession()).count, 1);
  await insertRow(admin, fenceRelation, { user_id: id });
  assert.equal(await closed(), true);
  await assert.rejects(writeSession(), { code: '42501', message: 'Identity unavailable' });

  await runSequentially(fenceRoutines, async routine => {
    const [row] = await login`select has_function_privilege(${routine}, 'EXECUTE') as allowed`;
    assert.equal(row.allowed, false, routine);
  });
  const scoped = (work: (tx: postgres.TransactionSql) => Promise<unknown>) =>
    asTenant(login, tenant, work, tenant, actor);
  const denied = { code: '42501' };
  await assert.rejects(
    scoped(tx => tx`select user_id from public.${tx(fenceRelation)}`),
    denied
  );
  await assert.rejects(
    scoped(tx => tx`delete from public.${tx(fenceRelation)} where user_id = ${id}`),
    denied
  );
  await assert.rejects(
    scoped(tx => tx`select public.member_sign_in_closed(${id})`),
    denied
  );
  assert.equal(await closed(), true);
}

async function proveMatrix(
  t: TestContext,
  owner: postgres.Sql,
  login: postgres.Sql,
  migrationOwner: postgres.Sql
) {
  const [session] = await login`select session_user as session, current_user as role,
    current_setting('session_replication_role') as replication,
    concat(current_setting('app.current_tenant_id', true), current_setting('app.current_access_tenant_id', true),
      current_setting('app.user_role', true), current_setting('app.current_actor_id', true),
      current_setting('app.current_actor_role', true), current_setting('app.current_actor_branch_id', true)) as scope`;
  assert.deepEqual(
    { ...session },
    { session: runtime, role: runtime, replication: 'origin', scope: '' }
  );

  const at = await seedGoldenRuntimeRows(owner);
  const makeScope = async (): Promise<Scope> => {
    const tenant = `matrix-${randomUUID()}`;
    const actor = { id: `staff-${randomUUID()}`, role: 'staff' };
    await insertRow(owner, 'tenants', {
      id: tenant,
      name: tenant,
      legal_name: tenant,
      country_code: 'MK',
    });
    await insertRow(owner, 'user', {
      id: actor.id,
      name: 'Matrix staff',
      email: `${actor.id}@example.test`,
      role: actor.role,
      tenant_id: tenant,
      emailVerified: true,
      createdAt: at.toISOString(),
      updatedAt: at.toISOString(),
    });
    return { tenant, actor };
  };
  const scopes: [Scope, Scope] = [await makeScope(), await makeScope()];
  const relations = await readCatalog(owner);
  const factory = createRowFactory(relations);
  // Keep the matrix's relation coverage and apply the latest grants to those relations.
  const candidates = [...runtimeGrantRelations.keys()].flatMap(name => {
    const grants = currentRuntimeGrantRelations.get(name);
    assert.ok(grants, `current inventory grants for ${name}`);
    if (!Object.keys(grants).length) return [];
    const relation = relations.get(name);
    assert.ok(relation, `inventory relation ${name} exists`);
    return tenantScoped(relation, relations) ? [{ relation, grants }] : [];
  });

  // Prove singleton books and today's windows before parent setup would create them.
  const first = new Map([
    ['exchange_rate_books', 0],
    ['exchange_rate_check_windows', 1],
  ]);
  candidates.sort((a, b) => (first.get(a.relation.name) ?? 2) - (first.get(b.relation.name) ?? 2));
  const unproven: string[] = [];
  try {
    for (const { relation, grants } of candidates) {
      await t.test(relation.name, async () => {
        try {
          await exerciseRelation(owner, login, relation, grants, scopes, factory);
        } catch (error) {
          const reason = error instanceof FixtureUnavailable ? ` (${error.message})` : '';
          unproven.push(`${relation.name}${reason}`);
          throw error;
        }
      });
    }
  } finally {
    t.diagnostic(
      `UNPROVEN (${unproven.length}/${candidates.length}): ${unproven.join(', ') || 'none'}`
    );
  }
  await t.test('0128 blocks a new session and denies runtime access to its own fence', () =>
    proveFence(migrationOwner, owner, login, scopes[0])
  );
}

test('restricted runtime login grant and tenant matrix', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('late', async (migrationOwner, scratchOwner, url, password) => {
    await migrationOwner`insert into legal_document_versions (kind, version, locale, text_sha256, review_status)
      values ('terms', 'matrix-terms', 'en', ${'a'.repeat(64)}, 'approved')`;
    await withDisposableClient(
      credential(url, runtime, password),
      { applicationName: 'runtime_grants_matrix' },
      login => proveMatrix(t, scratchOwner, login, migrationOwner)
    );
  });
});
