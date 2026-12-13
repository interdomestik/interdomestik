import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type postgres from 'postgres';
import { withDisposableClient } from '../../src/disposable-client';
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
import { currentRuntimeGrantRelations, runtimeGrantRelations } from '../runtime-grants.manifest';

async function proveMatrix(t: TestContext, owner: postgres.Sql, login: postgres.Sql) {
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
      await t.test(relation.name, async subtest => {
        try {
          const unprovenInsert = await exerciseRelation(
            owner,
            login,
            relation,
            grants,
            scopes,
            factory
          );
          if (unprovenInsert) {
            unproven.push(`${relation.name} (${unprovenInsert})`);
            subtest.skip(unprovenInsert);
          }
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
      login => proveMatrix(t, scratchOwner, login)
    );
  });
});
