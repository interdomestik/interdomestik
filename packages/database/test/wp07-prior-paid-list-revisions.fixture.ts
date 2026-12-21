import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DrizzleQueryError } from 'drizzle-orm';
import postgres from 'postgres';

import { digest, records, ref } from './wp09-import-records.fixture';
import { insert, seedSponsorScope, START, type Row } from './sponsor-seed.test-support';
import { sponsorCheckpointGrants, sponsorRuntimeRole } from '../src/release-sponsor-checkpoint';
import { migrateJournal, withScratchDatabase } from './pg/scratch-database';
import {
  migrateJournalBeforeNotificationDeliveries,
  migrateJournalThrough,
} from './journal-prefix.support';
import { runSequentially } from './in-order';
import { compareCodeUnits } from './runtime-grants.manifest';
import { seedSubjects } from './wp07-membership-periods.rows';

export const revisionTable = 'membership_prior_paid_list_revisions';
export type Connection = postgres.Sql | postgres.TransactionSql;

export async function assertRevisionAccess(db: postgres.Sql, runtimeRole: string) {
  const billing = 'interdomestik_office_billing_owner';
  const runtimes = [sponsorRuntimeRole, runtimeRole];
  const [{ owner }] = await db`select current_user as owner`;
  const grants = await db`
    with revisions as (select oid, relowner, relacl from pg_class
      where oid = 'public.membership_prior_paid_list_revisions'::regclass),
    grants as (
      select '*' as col, a.* from revisions c
      cross join lateral aclexplode(c.relacl) a where a.grantee <> c.relowner
      union all
      select attname::text, a.* from revisions c join pg_attribute r on r.attrelid = c.oid
      cross join lateral aclexplode(r.attacl) a
    )
    select grantee::regrole::text as role, col, privilege_type as privilege,
      grantor = current_user::regrole and not is_grantable as direct
    from grants`;
  const columns = [
    'tenant_id',
    'legal_entity_id',
    'list_id',
    'origin',
    'digest',
    'revision',
    'event_kind',
    'actor_user_id',
    'occurred_at',
  ];
  const expected = [billing, ...runtimes].flatMap(role =>
    (role === billing ? ['*'] : columns).flatMap(col =>
      ['SELECT', 'INSERT'].map(privilege => [role, col, privilege].join(':'))
    )
  );
  assert.ok(grants.every(row => row.direct === true));
  assert.deepEqual(
    grants.map(row => [row.role, row.col, row.privilege].join(':')).sort(compareCodeUnits),
    [...expected].sort(compareCodeUnits)
  );
  const policies = await db`select polname,
    array(select pg_get_userbyid(id)::text collate "C" from unnest(polroles) id order by 1) as roles
    from pg_policy where polrelid = 'public.membership_prior_paid_list_revisions'::regclass
    order by polname`;
  const audience = [owner, ...runtimes].sort(compareCodeUnits);
  assert.deepEqual(
    [...policies],
    [
      { polname: 'office_journal_append', roles: [billing] },
      { polname: 'office_journal_k1_reader', roles: [owner] },
      { polname: 'office_journal_read', roles: [billing] },
      { polname: 'wp18_revision_approve', roles: audience },
      { polname: 'wp18_revision_read', roles: audience },
    ]
  );
}

export async function seedRevisionLists(db: postgres.Sql) {
  const { first, second, other } = await seedSubjects(db);
  const entity = randomUUID();
  const otherEntity = randomUUID();
  await insert(db, 'legal_entities', {
    id: entity,
    tenant_id: first.tenant,
    legal_name: 'Prior-paid fixture',
    country_code: 'MK',
    updated_at: START,
  });
  await insert(db, 'legal_entities', {
    id: otherEntity,
    tenant_id: other.tenant,
    legal_name: 'Foreign prior-paid fixture',
    country_code: 'XK',
    updated_at: START,
  });
  async function list(tenant: string, legalEntity: string, actor: string) {
    const id = randomUUID();
    const fingerprint = digest(id);
    await db.begin(async tx => {
      await insert(tx, 'membership_import_lists', {
        id,
        tenant_id: tenant,
        legal_entity_id: legalEntity,
        origin: 'prior_paid_individual',
        source_key: 'b1-fixture',
        upload_key: id,
        upload_position: 1,
        upload_list_count: 1,
        upload_fingerprint: fingerprint,
        template_version: 'b1-fixture',
        canonicalization_version: 'b1-fixture',
        digest: fingerprint,
        row_count: 1,
        submitted_by: actor,
        submitted_at: START,
        verified_by: actor,
        verified_at: START,
      });
      await insert(tx, 'membership_import_rows', {
        id: randomUUID(),
        tenant_id: tenant,
        legal_entity_id: legalEntity,
        list_id: id,
        origin: 'prior_paid_individual',
        source_row: 1,
        email_alias_key: digest('row-' + id),
        evidence_class: 'invoice',
        evidence_ref: ref('invoice'),
        source_paid_through: '2041-01-01',
      });
    });
    return {
      tenant_id: tenant,
      legal_entity_id: legalEntity,
      list_id: id,
      origin: 'prior_paid_individual',
      digest: fingerprint,
      actor_user_id: actor,
    };
  }
  const home = await list(String(first.tenant), entity, String(first.member));
  const foreign = await list(String(other.tenant), otherEntity, String(other.member));
  return { home, foreign, secondActor: String(second.member), list };
}

export function approval(source: Row): Row {
  return {
    ...source,
    revision: 1,
    event_kind: 'approved',
    predecessor_revision: null,
    occurred_at: START,
    reason_code: null,
  };
}

export function revocation(source: Row): Row {
  return {
    ...source,
    revision: 2,
    event_kind: 'revoked',
    predecessor_revision: 1,
    occurred_at: '2040-01-02T00:00:00.000Z',
    reason_code: 'approval_withdrawn',
  };
}

export function insertRevision(db: Connection, value: Row) {
  return insert(db, revisionTable, value);
}

export async function seedCompanyRevisionList(db: postgres.Sql) {
  const scope = await seedSponsorScope(db);
  const rows = records(scope);
  const list: Row = {
    ...rows.membership_import_lists,
    origin: 'prior_paid_company',
    employer_approver_ref: null,
    employer_approved_at: null,
    employer_approval_ref: null,
    employer_approved_digest: null,
  };
  await db.begin(async tx => {
    await insert(tx, 'sponsor_contract_years', { ...rows.sponsor_contract_years, benefits: '{}' });
    await insert(tx, 'membership_import_lists', list);
    await insert(tx, 'membership_import_rows', {
      ...rows.membership_import_rows,
      origin: list.origin,
      evidence_class: 'invoice',
      evidence_ref: ref('invoice'),
      source_paid_through: '2041-01-01',
    });
    await insert(tx, 'sponsor_contract_year_seats', rows.sponsor_contract_year_seats);
  });
  return {
    tenant_id: scope.tenant,
    legal_entity_id: scope.entity,
    list_id: list.id,
    origin: list.origin,
    digest: list.digest,
    actor_user_id: scope.user,
  };
}

export async function proveSetOnlyPrivilegeRefusal(maintenance: postgres.Sql) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const application = 'wp07_b1_app_' + suffix;
  const stepping = 'wp07_b1_step_' + suffix;
  const folder = fileURLToPath(new URL('../drizzle', import.meta.url));
  await maintenance`create role ${maintenance(application)} nologin noinherit nosuperuser nobypassrls`;
  try {
    await maintenance`create role ${maintenance(stepping)} nologin inherit nosuperuser nobypassrls`;
    try {
      await maintenance`grant authenticated to ${maintenance(application)} with inherit true, set false, admin false`;
      await maintenance`grant ${maintenance(stepping)} to ${maintenance(application)} with inherit false, set true, admin false`;
      await maintenance`grant pg_read_all_data to ${maintenance(stepping)} with inherit true, set false, admin false`;
      await withScratchDatabase('wp07_b1_set', async db => {
        await migrateJournalBeforeNotificationDeliveries(db, folder);
        await runSequentially(sponsorCheckpointGrants, async ([relation, column]) => {
          await db`grant update (${db(column)}) on public.${db(relation)} to ${db(sponsorRuntimeRole)}`;
        });
        await migrateJournalThrough(db, folder, '0119_wp07_dormant_membership_periods');
        const [reachability] = await db`
          select has_table_privilege(${application}, 'public.membership_import_lists', 'SELECT') as application_read,
            has_table_privilege(${stepping}, 'public.membership_import_lists', 'SELECT') as stepping_read,
            pg_has_role(${application}, ${stepping}, 'SET') as can_set,
            pg_has_role(${application}, ${stepping}, 'USAGE') as can_inherit
        `;
        assert.deepEqual(reachability, {
          application_read: false,
          stepping_read: true,
          can_set: true,
          can_inherit: false,
        });
        await assert.rejects(migrateJournal(db, folder), (error: unknown) => {
          const cause = error instanceof DrizzleQueryError ? error.cause : error;
          assert.ok(cause instanceof postgres.PostgresError);
          assert.equal(cause.code, 'P0001');
          assert.match(
            cause.message,
            /^Dormant prior-paid list revisions has effective privileges/u
          );
          return true;
        });
        const [rolledBack] = await db`
          select to_regclass('public.membership_prior_paid_list_revisions')::text as relation,
            to_regclass('public.membership_import_lists_tenant_entity_origin_digest_uq')::text as source_key
        `;
        assert.deepEqual(rolledBack, { relation: null, source_key: null });
      });
    } finally {
      await maintenance`drop role ${maintenance(stepping)}`;
    }
  } finally {
    await maintenance`drop role ${maintenance(application)}`;
  }
}
