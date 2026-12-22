import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { withDisposableCleanup, withDisposableClient } from '../src/disposable-client';
import { sponsorCheckpointGrants, sponsorRuntimeRole } from '../src/release-sponsor-checkpoint';
import { runSequentially } from './in-order';
import {
  migrateJournalBeforeNotificationDeliveries,
  migrateJournalThrough,
} from './journal-prefix.support';
import {
  migrateJournal,
  type ScratchClient,
  type ScratchDatabaseIdentity,
  withScratchDatabase,
  withScratchDatabaseTemplate,
} from './pg/scratch-database';
import { quoteSqlLiteral } from './rls-test-connection';
import { credential, provision } from './runtime-grants-fixture';

const migrations = fileURLToPath(new URL('../drizzle', import.meta.url));
const apiRoles = ['anon', 'authenticated', 'service_role'] as const;
const applicationRoles = [...apiRoles, sponsorRuntimeRole];
const periodTable = 'public.membership_periods';
const tablePrivileges = 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER';
const columnPrivileges = 'SELECT, INSERT, UPDATE, REFERENCES';
const compareRoleNames = (left: string, right: string) => left.localeCompare(right);

async function expectNoEffectivePrivileges(db: ScratchClient, roles: readonly string[]) {
  const privileges = await db<{ role_name: string; table_grant: boolean; column_grant: boolean }[]>`
    select role_name,
      pg_catalog.has_table_privilege(role_name, ${periodTable}, ${tablePrivileges}) as table_grant,
      pg_catalog.has_any_column_privilege(role_name, ${periodTable}, ${columnPrivileges}) as column_grant
    from unnest(${roles}::text[]) as roles(role_name) order by role_name
  `;
  assert.deepEqual(
    [...privileges],
    [...roles]
      .sort(compareRoleNames)
      .map(role_name => ({ role_name, table_grant: false, column_grant: false }))
  );
}

async function buildWithSupabaseDefaults(db: ScratchClient, carrier: string, historical = false) {
  await migrateJournalBeforeNotificationDeliveries(db, migrations);
  await runSequentially(sponsorCheckpointGrants, async ([relation, column]) => {
    await db`grant update (${db(column)}) on public.${db(relation)} to ${db(sponsorRuntimeRole)}`;
  });
  await migrateJournalThrough(db, migrations, '0118_wp09_import_assignment_capacity');

  // Model the default grants on the new relation without changing the predecessor journal's ACLs.
  await db`alter default privileges in schema public grant all on tables to PUBLIC,
    ${db(apiRoles[0])}, ${db(apiRoles[1])}, ${db(apiRoles[2])}, ${db(sponsorRuntimeRole)}, ${db(carrier)}`;
  await db`grant ${db(carrier)} to authenticated with inherit true, set false, admin false`;
  await db`create table public.wp07_default_grants_witness (id integer)`;
  try {
    const grants = await db<{ role_name: string }[]>`
      select role_name from unnest(${[...applicationRoles, carrier]}::text[]) as roles(role_name)
      where pg_catalog.has_table_privilege(role_name, 'public.wp07_default_grants_witness', 'TRUNCATE')
      order by role_name
    `;
    assert.deepEqual(
      grants.map(row => row.role_name),
      [...applicationRoles, carrier].sort(compareRoleNames)
    );
    await db`revoke all on public.wp07_default_grants_witness from PUBLIC, authenticated`;
    const [inherited] = await db`
      select pg_catalog.has_table_privilege('authenticated', 'public.wp07_default_grants_witness', 'TRUNCATE') as allowed
    `;
    assert.equal(
      inherited.allowed,
      true,
      'auth inherits the carrier default without a direct grant'
    );
  } finally {
    await db`drop table public.wp07_default_grants_witness`;
  }

  await migrateJournalThrough(db, migrations, '0120_wp07_prior_paid_list_revisions');
  await expectNoEffectivePrivileges(db, [...applicationRoles, carrier]);
  const [posture] = await db`
    select relation.relrowsecurity as enabled, relation.relforcerowsecurity as forced,
      (select count(*)::int from pg_catalog.pg_policy where polrelid = relation.oid) as policies,
      exists (
        select from pg_catalog.aclexplode(relation.relacl) as acl where acl.grantee <> relation.relowner
      ) as extra_table_acl,
      exists (select from pg_catalog.pg_attribute where attrelid = relation.oid and attacl is not null) as column_acl
    from pg_catalog.pg_class as relation where relation.oid = 'public.membership_periods'::regclass
  `;
  assert.deepEqual(posture, {
    enabled: true,
    forced: true,
    policies: 0,
    extra_table_acl: false,
    column_acl: false,
  });
  assert.deepEqual(
    [...(await db`select count(*)::int as count from public.membership_periods`)],
    [{ count: 0 }]
  );

  // Stock provisioning rejects creator defaults for PUBLIC or runtime. Reset the scratch defaults
  // after both dormant WP-07 migrations before applying later entries to the same journal.
  // This does not alter any ACL on the WP-07 relations.
  await db`alter default privileges in schema public revoke all on tables from PUBLIC,
    ${db(apiRoles[0])}, ${db(apiRoles[1])}, ${db(apiRoles[2])}, ${db(sponsorRuntimeRole)}, ${db(carrier)}`;
  if (historical) return migrateJournalThrough(db, migrations, '0126_k1_pilot_role_writer');
  await migrateJournal(db, migrations);
}

export type PeriodsFixture = {
  db: ScratchClient;
  runtime: ScratchClient;
  runtimeRole: string;
  scratchUrl: URL;
};

export type PeriodsTemplate = Readonly<{ database: ScratchDatabaseIdentity; carrier: string }>;
type CreateFixtureRole = (role: string, create: () => Promise<unknown>) => Promise<void>;

function withPeriodsRoles<T>(
  work: (maintenance: ScratchClient, createRole: CreateFixtureRole) => Promise<T>
): Promise<T> {
  return withDisposableClient(
    process.env.DATABASE_URL ?? '',
    { applicationName: 'wp07_periods_roles' },
    async maintenance => {
      const createdRoles: string[] = [];
      return withDisposableCleanup(
        async () => {
          const createRole: CreateFixtureRole = async (role, create) => {
            await create();
            createdRoles.push(role);
          };
          await runSequentially(applicationRoles, async role => {
            const [existing] =
              await maintenance`select 1 from pg_catalog.pg_roles where rolname = ${role}`;
            if (!existing) {
              if (role === 'service_role') {
                await createRole(
                  role,
                  () => maintenance`create role ${maintenance(role)} nologin nosuperuser bypassrls`
                );
              } else {
                await createRole(
                  role,
                  () =>
                    maintenance`create role ${maintenance(role)} nologin nosuperuser nobypassrls`
                );
              }
            }
          });
          return work(maintenance, createRole);
        },
        async () => {
          createdRoles.reverse();
          await runSequentially(createdRoles, async role => {
            await maintenance`drop role ${maintenance(role)}`;
          });
        },
        'WP-07 scratch migration proof and role cleanup both failed'
      );
    }
  );
}

function createFixtureCarrier(
  maintenance: ScratchClient,
  createRole: CreateFixtureRole,
  carrier: string
): Promise<void> {
  return createRole(
    carrier,
    () => maintenance`create role ${maintenance(carrier)} nologin nosuperuser nobypassrls`
  );
}

export function withPeriodsTemplate<T>(
  work: (template: PeriodsTemplate) => Promise<T>
): Promise<T> {
  const carrier = `wp07_acl_${randomBytes(6).toString('hex')}`;
  return withPeriodsRoles(async (maintenance, createRole) => {
    await createFixtureCarrier(maintenance, createRole, carrier);
    return withScratchDatabaseTemplate(
      'wp07_periods_template',
      async db => {
        try {
          await buildWithSupabaseDefaults(db, carrier);
        } finally {
          // The default-grant witness is complete. Do not expose its membership to other files.
          await maintenance`revoke ${maintenance(carrier)} from authenticated`;
        }
      },
      database => work({ database, carrier })
    );
  });
}

export async function withPeriodsFixture(
  work: (fixture: PeriodsFixture) => Promise<void>,
  template?: PeriodsTemplate,
  historical = false
) {
  const suffix = randomBytes(6).toString('hex');
  const carrier = template?.carrier ?? `wp07_acl_${suffix}`;
  const runtimeRole = `interdomestik_e2e_runtime_wp07${suffix}`;
  const password = randomBytes(24).toString('hex');
  return withPeriodsRoles(async (maintenance, createRole) => {
    if (!template) await createFixtureCarrier(maintenance, createRole, carrier);
    await createRole(
      runtimeRole,
      () =>
        maintenance`create role ${maintenance(runtimeRole)} login noinherit nosuperuser nobypassrls password ${maintenance.unsafe(quoteSqlLiteral(password))}`
    );
    await withScratchDatabase(
      'wp07_periods',
      async (db, _maintenance, scratchUrl) => {
        if (!template) await buildWithSupabaseDefaults(db, carrier, historical);
        await provision(db, sponsorRuntimeRole);
        await provision(db, runtimeRole);
        await expectNoEffectivePrivileges(db, [...applicationRoles, carrier, runtimeRole]);
        await withDisposableClient(
          credential(scratchUrl, runtimeRole, password),
          { applicationName: 'wp07_periods_runtime' },
          runtime => work({ db, runtime, runtimeRole, scratchUrl })
        );
      },
      { template: template?.database }
    );
  });
}
