import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import { withDisposableClient, withDisposableCleanup } from '../src/disposable-client';
import { inspectReleaseRuntimeAcl } from '../src/release-runtime-acl';
import { privacyOwner } from '../src/release-privacy-owner-pins';
import { sponsorCheckpointGrants, sponsorRuntimeRole } from '../src/release-sponsor-checkpoint';
import * as schema from '../src/schema';
import { runSeedGoldenSteps } from '../src/seed-golden/index';
import { createSeedConfig } from '../src/seed-types';
import { homeActor, homeTenant, seedActors } from './claim-correspondence.fixture';
import { runSequentially } from './in-order';
import {
  migrateJournalBeforeNotificationDeliveries,
  migrateJournalThrough,
} from './journal-prefix.support';
import { migrateJournal, withScratchDatabase } from './pg/scratch-database';
import { quoteIdentifier, quoteSqlLiteral } from './rls-test-connection';
import { installationCapabilityRoles } from './runtime-grants-installation-roles';
import { asTenant } from './runtime-grants-restricted.proof';
import { sortColumnAcls, withPrivacyColumnReads } from './runtime-grants-privacy-acl.fixture';
const folder = fileURLToPath(new URL('../drizzle/', import.meta.url));
export const runtime = sponsorRuntimeRole;
export const provision = (sql: postgres.Sql | postgres.TransactionSql, role: string = runtime) =>
  sql`select public.interdomestik_apply_runtime_grants(${role})`;

export function credential(url: URL, role: string, password: string) {
  const copy = new URL(url);
  copy.username = role;
  copy.password = password;
  return copy.toString();
}

export async function seedGoldenRuntimeRows(admin: postgres.Sql) {
  const { at } = createSeedConfig('golden', new Date('2026-01-02T00:00:00.000Z'));
  await runSeedGoldenSteps({ at, db: drizzle(admin, { schema }), schema, sql });
  return at();
}

export async function readRuntimeAcl(client: postgres.Sql, role: string = runtime) {
  const handle = await client.reserve();
  try {
    const report = await inspectReleaseRuntimeAcl(handle, role);
    // Revoking and regranting can move an ACL item without changing the grant.
    return { ...report, relations: report.relations.map(sortColumnAcls) };
  } finally {
    handle.release();
  }
}

async function checkpoint(sql: postgres.Sql) {
  await migrateJournalBeforeNotificationDeliveries(sql, folder);
  await runSequentially(sponsorCheckpointGrants, async ([relation, column]) => {
    await sql`grant update (${sql(column)}) on public.${sql(relation)} to ${sql(runtime)}`;
  });
}

const retained = new Set([
  'claim_authorities',
  'claim_case_fields',
  'claim_correspondence',
  'claim_correspondence_documents',
  'claim_correspondence_received_documents',
  'claim_correspondence_received_seals',
  'claim_inbound_pilot_cases',
  'claim_inbound_upload_decisions',
  'claim_inbound_object_verifications',
  'claim_response_requests',
  'exchange_rate_books',
  'exchange_rate_check_events',
  'exchange_rate_check_windows',
  'exchange_rate_verification_limits',
  'exchange_rate_verifications',
  'exchange_rates',
  'legal_acceptances',
  'legal_document_versions',
  'membership_ledger_entries',
  'membership_plan_versions',
  'membership_sale_channels',
  'membership_sale_claims',
  'membership_sale_kinds',
  'membership_sales',
  'notification_deliveries',
  'notification_preview_restrictions',
  'sponsor_handover_cancel_attempts',
  'sponsor_handover_charges',
  'sponsor_handover_intents',
  'sponsor_mail_outbox',
  'sponsor_revision_decisions',
  'sponsor_roster_entries',
  'sponsor_term_revisions',
  'sponsor_terms',
  'sponsors',
  'support_handoff_first_responses',
  'user_locale_preferences',
]);

// 0134's approved product matrix on the 0115 retained relations. PostgreSQL needs
// UPDATE on the first key column for a row lock; the migration's policies deny writes.
const privacyCopyGrants: Partial<Record<string, { select: readonly string[]; lock: string }>> = {
  claim_authorities: {
    select: ['expires_at', 'granted_at', 'kind', 'purpose', 'revoked_at', 'scope'],
    lock: 'id',
  },
  claim_case_fields: {
    select: [
      'case_follow_up_at',
      'coverage_verification_status',
      'insurance_proof_reference',
      'other_vehicle_country_code',
      'outside_handling_party',
    ],
    lock: 'tenant_id',
  },
  claim_correspondence: {
    select: ['body', 'channel', 'direction', 'occurred_at', 'party_organisation'],
    lock: 'id',
  },
  legal_acceptances: {
    select: ['accepted_at', 'document_kind', 'document_version', 'locale'],
    lock: 'id',
  },
  membership_sales: {
    select: [
      'amount_mkd_minor',
      'channel',
      'due_on',
      'kind',
      'plan_members_included',
      'plan_tier',
      'price_currency',
      'price_minor',
      'sold_at',
      'sold_on',
      'voided_at',
    ],
    lock: 'id',
  },
  notification_deliveries: { select: ['channel', 'kind', 'sent_at', 'state'], lock: 'id' },
  sponsor_roster_entries: { select: ['left_company_at', 'opted_out_at'], lock: 'id' },
  user_locale_preferences: { select: ['locale'], lock: 'tenant_id' },
};

function withPrivacyCopyColumnGrants(row: ReturnType<typeof withPrivacyColumnReads>) {
  const grant = privacyCopyGrants[row.relation];
  if (!grant) return row;
  const ownerRead = `${privacyOwner}=r/${row.owner}`;
  return sortColumnAcls({
    ...row,
    columns: row.columns.map(column => {
      const canLock = column.name === grant.lock;
      const canRead = grant.select.includes(column.name);
      if (!canLock && !canRead) return column;

      const previous = column.acl?.slice(1, -1);
      if (previous?.includes(ownerRead)) {
        const rights = canLock
          ? previous.replace(ownerRead, `${privacyOwner}=rw/${row.owner}`)
          : previous;
        return { ...column, acl: `{${rights}}` };
      }
      const added = `${privacyOwner}=${canRead ? 'r' : ''}${canLock ? 'w' : ''}/${row.owner}`;
      return { ...column, acl: `{${[previous, added].filter(Boolean).join(',')}}` };
    }),
  });
}

type MigrationOrder =
  'present' | 'late' | 'late-unprovisioned' | 'legacy' | 'populated' | 'outcomes-predecessor';

type MigrationOwnerWork<T> = (
  sql: postgres.Sql,
  admin: postgres.Sql,
  url: URL,
  password: string
) => Promise<T>;

async function proveMigrationOwner<T>(
  sql: postgres.Sql,
  context: {
    admin: postgres.Sql;
    url: URL;
    role: string;
    runtimePassword: string;
    order: MigrationOrder;
    work: MigrationOwnerWork<T>;
    populate?: (admin: postgres.Sql) => Promise<void>;
  }
): Promise<T> {
  const { admin, url, role, runtimePassword, order, work, populate } = context;
  assert.deepEqual(
    [
      ...(await sql`select current_user as owner, rolsuper, rolcreaterole
                from pg_roles where rolname = current_user`),
    ],
    [{ owner: role, rolsuper: false, rolcreaterole: true }]
  );
  const makeRuntime = () =>
    sql.unsafe(
      `create role ${quoteIdentifier(runtime)} login noinherit nosuperuser nobypassrls password ${quoteSqlLiteral(runtimePassword)}`
    );
  if (order === 'present' || order === 'legacy' || order === 'outcomes-predecessor') {
    await makeRuntime();
    await sql`grant usage on schema public to ${sql(runtime)}`;
    await checkpoint(sql);
    if (order === 'outcomes-predecessor') {
      await migrateJournalThrough(sql, folder, '0132_wp12_recipient_proof');
      return work(sql, admin, url, runtimePassword);
    }
    await migrateJournalThrough(sql, folder, '0115_case_tenant_binding');
    const before = (await readRuntimeAcl(sql)).relations.filter(row => retained.has(row.relation));
    if (order === 'legacy') {
      await seedActors(admin);
      await sql`grant select, insert, update, delete on all tables in schema public to ${sql(runtime)}`;
      await sql`grant update (id, tenant_id) on public.claim to ${sql(runtime)}`;
      await withDisposableClient(
        credential(url, runtime, runtimePassword),
        { applicationName: 'runtime_grants_predecessor_writer' },
        restricted => provePushVersionFence(admin, restricted, 'before')
      );
    }
    await migrateJournal(sql, folder);
    const after = (await readRuntimeAcl(sql)).relations.filter(row => retained.has(row.relation));
    const privileges = (rows: typeof before) => rows.map(({ triggers: _triggers, ...row }) => row);
    assert.equal(before.length, 37);
    // 0125 admits only the sale identity lock needed to bind a receipt to its source.
    const expected = privileges(before).map(row =>
      row.relation !== 'membership_sales'
        ? row
        : {
            ...row,
            columns: row.columns.map(column =>
              column.name !== 'id'
                ? column
                : {
                    ...column,
                    acl: `{${runtime}=w/${row.owner}}`,
                    effective: [...column.effective, 'UPDATE'].sort((left, right) =>
                      left.localeCompare(right)
                    ),
                  }
            ),
          }
    );
    if (order === 'present')
      assert.deepEqual(
        privileges(after),
        expected.map(withPrivacyColumnReads).map(withPrivacyCopyColumnGrants)
      );
  } else {
    if (order === 'populated') {
      // N-1 -> N: the journal stops before the vehicle writer, `populate` fills the database
      // with rows that earlier code could write, and the rest of the journal is then applied.
      await migrateJournalThrough(sql, folder, '0121_office_agent_contact_requests');
      assert.ok(populate, 'the populated order needs its rows');
      await populate(admin);
    }
    await migrateJournal(sql, folder);
    await makeRuntime();
    if (order === 'late-unprovisioned') {
      return work(sql, admin, url, runtimePassword);
    }
    await sql`grant usage on schema public to ${sql(runtime)}`;
    await provision(sql);
  }
  await provision(sql);
  const [schema] = await sql`select pg_get_userbyid(nspowner) as owner,
              array(select pg_get_userbyid(a.grantor) from aclexplode(nspacl) a
                where a.grantee = ${runtime}::regrole and a.privilege_type = 'USAGE' and not a.is_grantable) as grantors
              from pg_namespace where nspname = 'public'`;
  assert.deepEqual({ ...schema }, { owner: 'pg_database_owner', grantors: ['pg_database_owner'] });
  return work(sql, admin, url, runtimePassword);
}

export async function withMigrationOwner<T>(
  order: MigrationOrder,
  work: MigrationOwnerWork<T>,
  populate?: (admin: postgres.Sql) => Promise<void>
) {
  return withDisposableClient(
    process.env.DATABASE_URL!,
    { applicationName: 'runtime_grants_maintenance' },
    async maintenance => {
      const role = `b1_owner_${randomBytes(6).toString('hex')}`;
      const ownerPassword = randomBytes(24).toString('hex');
      const runtimePassword = randomBytes(24).toString('hex');
      assert.equal(
        (await maintenance`select 1 from pg_roles where rolname = ${runtime}`).length,
        0
      );
      await maintenance.unsafe(
        `create role ${quoteIdentifier(role)} login createrole nosuperuser nobypassrls noinherit password ${quoteSqlLiteral(ownerPassword)}`
      );
      return withDisposableCleanup(
        async () => {
          await runSequentially(installationCapabilityRoles, async name => {
            const [existing] = await maintenance`select 1 from pg_roles where rolname = ${name}`;
            // An earlier disposable build may have created the shared installation roles.
            if (existing) {
              await maintenance`grant ${maintenance(name)} to ${maintenance(role)}
              with admin true, inherit false, set false`;
            }
          });
          return withScratchDatabase(
            'b1_runtime',
            (admin, _maintenance, url) =>
              withDisposableClient(
                credential(url, role, ownerPassword),
                { applicationName: 'runtime_grants_owner' },
                sql =>
                  proveMigrationOwner(sql, {
                    admin,
                    url,
                    role,
                    runtimePassword,
                    order,
                    work,
                    populate,
                  })
              ),
            { owner: role }
          );
        },
        async () => {
          await maintenance`drop role if exists ${maintenance(runtime)}`;
          await maintenance`drop role ${maintenance(role)}`;
        },
        'Runtime grant fixture and disposable role cleanup both failed'
      );
    }
  );
}

export async function provePushVersionFence(
  admin: postgres.Sql,
  login: postgres.Sql,
  phase: 'before' | 'after'
) {
  const id = 'fixture-legacy-push';
  const endpoint = 'https://example.test/legacy-push';
  if (phase === 'before') {
    await admin`insert into push_subscriptions (id, tenant_id, user_id, endpoint, p256dh, auth, updated_at)
      values (${id}, ${homeTenant}, ${homeActor}, ${endpoint}, 'test-key', 'old-auth', now())`;
  }
  const predecessor = () =>
    asTenant(login, homeTenant, async tx => [
      ...(await tx`update push_subscriptions set tenant_id = ${homeTenant}, user_id = ${homeActor},
      endpoint = ${endpoint}, auth = 'predecessor-auth'
      where tenant_id = ${homeTenant} and user_id = ${homeActor} and endpoint = ${endpoint} returning id`),
    ]);
  if (phase === 'before') assert.deepEqual(await predecessor(), [{ id }]);
  else await assert.rejects(predecessor(), { code: '42501' });
  const result = await asTenant(login, homeTenant, async tx => [
    ...(await tx`update push_subscriptions set auth = 'compatible-auth'
      where tenant_id = ${homeTenant} and user_id = ${homeActor} and endpoint = ${endpoint} returning id`),
  ]);
  assert.deepEqual(result, [{ id }]);
  assert.deepEqual(
    [...(await admin`select auth from push_subscriptions where id = ${id}`)],
    [{ auth: 'compatible-auth' }]
  );
}
