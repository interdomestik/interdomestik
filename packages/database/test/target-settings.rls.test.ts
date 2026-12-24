// Part 8 of DIRECTION.md: the two readiness queries run on a database built from the journal, read
// only, and show a wrong setting. The evaluator has its own tests in scripts/ci.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { openDisposableClient } from '../src/disposable-client';

const ROLE_MODULE: string = '../../../scripts/e2e-runtime-role.mjs';
type RoleModule = { provisionE2eRuntimeRole: (input: { adminUrl: string }) => Promise<string> };

const query = (name: string) =>
  readFileSync(new URL(`../../../scripts/release-readiness/${name}.sql`, import.meta.url), 'utf8');

type Settings = {
  apiRoles: unknown[];
  counts: Record<string, number | null>;
  definerFunctionsOpenToApi: string[];
  policiesToReview: string[];
  project: string | null;
  tablesWithoutRowSecurity: string[];
  tenantDefaults: string[];
  viewsWithOwnerRights: string[];
};
type Reads = {
  login: string;
  project: string | null;
  tables: number;
  tenant: string | null;
  visible: object;
};

/** Every client is guarded (R-13): a target that is not disposable is refused before a connection. */
async function proveReadiness(adminUrl: string) {
  const admin = openDisposableClient(adminUrl, { applicationName: 'readiness_admin' });
  try {
    const read = async () =>
      admin.begin('read only', async tx => {
        const [row] = await tx.unsafe<{ target_settings: Settings }[]>(query('target-settings'));
        return row.target_settings;
      });
    const { entries } = JSON.parse(
      readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')
    ) as { entries: { when: number }[] };

    const clean = await read();
    assert.equal(clean.counts.migrations, entries.length);
    assert.equal(clean.counts.newestMigration, Math.max(...entries.map(entry => entry.when)));
    assert.deepEqual(clean.tablesWithoutRowSecurity, []);
    assert.deepEqual(clean.tenantDefaults, []);
    assert.deepEqual(clean.viewsWithOwnerRights, []);

    // The mark of the project is read by both queries; it is set and rolled back here.
    const PROJECT = 'abcdefghijklmnopqrst';
    const rolledBack = new Error('rolled back');
    await admin
      .begin(async tx => {
        const [{ name }] = await tx<
          { name: string }[]
        >`select quote_ident(current_database()) as name`;
        const marked = async (mark: string) => {
          await tx.unsafe(`comment on database ${name} is '${mark}'`);
          const [settings] = await tx.unsafe<{ target_settings: Settings }[]>(
            query('target-settings')
          );
          const [reads] = await tx.unsafe<{ tenant_reads: Reads }[]>(query('tenant-reads'));
          return [settings.target_settings.project, reads.tenant_reads.project];
        };
        assert.deepEqual(await marked(`interdomestik project ${PROJECT}`), [PROJECT, PROJECT]);
        assert.deepEqual(await marked('another text'), [null, null]);
        throw rolledBack;
      })
      .catch(error => assert.equal(error, rolledBack));

    // A wrong setting shows, inside a transaction that is rolled back.
    await admin
      .begin(async tx => {
        await tx.unsafe('create table public.readiness_open_table (tenant_id text default $$x$$)');
        await tx.unsafe(
          'create table public.readiness_open_policy (tenant_id text); create policy open on public.readiness_open_policy using (true)'
        );
        await tx.unsafe(
          'create function public.readiness_owner_rights() returns int language sql security definer as $$ select 1 $$'
        );
        const [row] = await tx.unsafe<{ target_settings: Settings }[]>(query('target-settings'));
        const wrong = row.target_settings;
        assert.deepEqual(wrong.tablesWithoutRowSecurity, [
          'readiness_open_policy',
          'readiness_open_table',
        ]);
        assert.deepEqual(wrong.tenantDefaults, ['readiness_open_table']);
        assert.ok(wrong.definerFunctionsOpenToApi.includes('public.readiness_owner_rights'));
        assert.ok(wrong.policiesToReview.includes('readiness_open_policy: open'));
        throw rolledBack;
      })
      .catch(error => assert.equal(error, rolledBack));

    const { provisionE2eRuntimeRole } = (await import(ROLE_MODULE)) as RoleModule;
    const runtime = openDisposableClient(await provisionE2eRuntimeRole({ adminUrl }), {
      applicationName: 'readiness_runtime',
    });
    try {
      const reads = async (tenant?: string) =>
        runtime.begin('read only', async tx => {
          if (tenant) {
            await tx`select set_config('app.current_tenant_id', ${tenant}, true),
              set_config('app.current_access_tenant_id', ${tenant}, true)`;
          }
          const [row] = await tx.unsafe<{ tenant_reads: Reads }[]>(query('tenant-reads'));
          return row.tenant_reads;
        });
      const without = await reads();
      assert.equal(without.tenant, null);
      assert.ok(without.tables > 50, `${without.tables} tables`);
      assert.deepEqual(without.visible, {}, 'no table shows a row without a tenant');
      const unknown = await reads('readiness-unknown-tenant');
      assert.equal(unknown.tenant, 'readiness-unknown-tenant');
      // Three lists hold no tenant's data: legal text versions, sale channels and sale kinds. Their
      // policies ask for any tenant setting (0102, 0108), so they are the only rows seen here.
      const shared = Object.keys(unknown.visible).sort((a, b) => a.localeCompare(b));
      assert.deepEqual(shared, [
        'legal_document_versions',
        'membership_sale_channels',
        'membership_sale_kinds',
      ]);
    } finally {
      await runtime.end();
    }
  } finally {
    await admin.end();
  }
}

test('the readiness queries read a journal-built database and see a wrong setting', async t => {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    assert.notEqual(process.env.REQUIRE_RLS_INTEGRATION, '1', 'DATABASE_URL is required');
    t.skip('DATABASE_URL is required');
    return;
  }
  await proveReadiness(adminUrl);
});

test('a database that is not disposable is refused before a client exists', async () => {
  const hosted = 'postgresql://postgres:fixture@db.example.test:5432/postgres';
  await assert.rejects(proveReadiness(hosted), /Seed target refused/u);
});
