import assert from 'node:assert/strict';
import test from 'node:test';

import { provision } from './runtime-grants-fixture';
import type { Row } from './sponsor-seed.test-support';
import { asTenant } from './runtime-grants-restricted.proof';
import {
  approval,
  insertRevision,
  revocation,
  seedRevisionLists,
  seedCompanyRevisionList,
  revisionTable,
  proveSetOnlyPrivilegeRefusal,
} from './wp07-prior-paid-list-revisions.fixture';
import { expectPeriodRejection } from './wp07-membership-periods.rows';
import { scratchServerMissing } from './pg/scratch-database';
import { withPeriodsFixture as withJournal } from './wp07-membership-periods.fixture';

// Preserve the last dormant checkpoint. WP-18 exercises the newly admitted runtime.
const withPeriodsFixture = (work: Parameters<typeof withJournal>[0]) =>
  withJournal(work, undefined, true);

test('WP-07 B1 journal installs a forced-RLS prior-paid revision relation with no policies', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withPeriodsFixture(async ({ db }) => {
    const [relation] = await db`
      select to_regclass('public.membership_prior_paid_list_revisions')::text as name
    `;
    assert.equal(relation.name, 'membership_prior_paid_list_revisions');
    const [posture] = await db`
      select relrowsecurity as enabled, relforcerowsecurity as forced,
        (select count(*)::int from pg_policy where polrelid = relation.oid) as policies
      from pg_class relation
      where relation.oid = 'public.membership_prior_paid_list_revisions'::regclass
    `;
    assert.deepEqual(posture, { enabled: true, forced: true, policies: 0 });
  });
});

test('WP-07 B1 journal keeps the revision relation forced-RLS with the 0127 import and 0129 office policies', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withJournal(async ({ db }) => {
    const [relation] = await db`
      select to_regclass('public.membership_prior_paid_list_revisions')::text as name
    `;
    assert.equal(relation.name, 'membership_prior_paid_list_revisions');
    const [posture] = await db`
      select relrowsecurity as enabled, relforcerowsecurity as forced,
        (select array_agg(polname::text order by polname) from pg_policy
          where polrelid = relation.oid) as policies
      from pg_class relation
      where relation.oid = 'public.membership_prior_paid_list_revisions'::regclass
    `;
    // 0127 adds the two runtime policies. 0129 adds the Billing reader/appender and the narrowed K1 reader.
    assert.deepEqual(posture, {
      enabled: true,
      forced: true,
      policies: [
        'office_journal_append',
        'office_journal_k1_reader',
        'office_journal_read',
        'wp18_revision_approve',
        'wp18_revision_read',
      ],
    });
    // No runtime login is provisioned in this fresh database. Only the Billing owner has table grants.
    const [acl] = await db`
        select coalesce((
          select array_agg(r.rolname::text || ':' || acl.privilege_type
            order by r.rolname, acl.privilege_type)
          from pg_class c, lateral aclexplode(c.relacl) acl
          join pg_roles r on r.oid = acl.grantee
          where c.oid = 'public.membership_prior_paid_list_revisions'::regclass
            and acl.grantee <> c.relowner
        ), '{}') as extra_acl,
        exists (select from pg_attribute
          where attrelid = 'public.membership_prior_paid_list_revisions'::regclass
            and attacl is not null) as column_acl
      `;
    assert.deepEqual(acl, {
      extra_acl: [
        'interdomestik_office_billing_owner:INSERT',
        'interdomestik_office_billing_owner:SELECT',
      ],
      column_acl: false,
    });
  });
});

test('WP-07 B1 binds prior-paid evidence and rejects malformed approval or terminal revision', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withPeriodsFixture(async ({ db }) => {
    const { home, foreign } = await seedRevisionLists(db);
    await insertRevision(db, approval(home));
    await insertRevision(db, revocation(home));
    const rows =
      await db`select revision, event_kind from membership_prior_paid_list_revisions order by revision`;
    assert.deepEqual(
      [...rows],
      [
        { revision: 1, event_kind: 'approved' },
        { revision: 2, event_kind: 'revoked' },
      ]
    );
    await expectPeriodRejection(insertRevision(db, approval(home)), '23505');
    await expectPeriodRejection(
      insertRevision(db, { ...revocation(home), revision: 3, predecessor_revision: 2 }),
      '23514'
    );
    await expectPeriodRejection(insertRevision(db, revocation(foreign)), '23503');
    await expectPeriodRejection(
      insertRevision(db, { ...revocation(foreign), predecessor_revision: null }),
      '23514'
    );
    await expectPeriodRejection(
      insertRevision(db, { ...revocation(foreign), predecessor_revision: 2 }),
      '23514'
    );
    const malformedEvents: Row[] = [
      { revision: 2 },
      { event_kind: 'revoked' },
      { predecessor_revision: 1 },
      { reason_code: 'unexpected' },
      { origin: 'new_company' },
      { occurred_at: 'infinity' },
    ];
    for (const patch of malformedEvents) {
      await expectPeriodRejection(insertRevision(db, { ...approval(foreign), ...patch }), '23514');
    }
    for (const column of [
      'tenant_id',
      'legal_entity_id',
      'list_id',
      'origin',
      'digest',
      'revision',
      'event_kind',
      'actor_user_id',
      'occurred_at',
    ]) {
      await expectPeriodRejection(
        insertRevision(db, { ...approval(foreign), [column]: null }),
        '23502'
      );
    }
    const foreignIdentity: Row[] = [
      { tenant_id: home.tenant_id },
      { legal_entity_id: home.legal_entity_id },
      { list_id: home.list_id },
      { digest: home.digest },
      { origin: 'prior_paid_company' },
      { actor_user_id: home.actor_user_id },
    ];
    for (const patch of foreignIdentity) {
      await expectPeriodRejection(insertRevision(db, { ...approval(foreign), ...patch }), '23503');
    }
    await insertRevision(db, approval(foreign));
    for (const reason_code of ['', ' ', 'UPPERCASE', 'x'.repeat(33)]) {
      await expectPeriodRejection(
        insertRevision(db, { ...revocation(foreign), reason_code }),
        '23514'
      );
    }
    await assert.rejects(
      db.begin(async tx => {
        await insertRevision(tx, revocation(foreign));
        throw new Error('B1 fixture rollback');
      }),
      /B1 fixture rollback/
    );
    const [retained] =
      await db`select count(*)::int as count from membership_prior_paid_list_revisions where list_id = ${foreign.list_id}`;
    assert.equal(retained.count, 1);
    await insertRevision(db, revocation(foreign));
  });
});

test('WP-07 B1 keeps provisioned and inherited runtime roles denied after provisioner reapply', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withPeriodsFixture(async ({ db, runtime, runtimeRole }) => {
    const { home } = await seedRevisionLists(db);
    await insertRevision(db, approval(home));
    await provision(db, runtimeRole);
    const descendant = runtimeRole + '_child';
    await db`create role ${db(descendant)} nologin nosuperuser nobypassrls inherit`;
    try {
      await db`grant ${db(runtimeRole)} to ${db(descendant)} with inherit true, set false, admin false`;
      for (const role of [
        'anon',
        'authenticated',
        'service_role',
        'interdomestik_runtime_rls',
        runtimeRole,
        descendant,
      ]) {
        const [privileges] = await db`
          select has_table_privilege(${role}, ${'public.' + revisionTable},
            'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as table_grant,
            has_any_column_privilege(${role}, ${'public.' + revisionTable},
              'SELECT, INSERT, UPDATE, REFERENCES') as column_grant
        `;
        assert.deepEqual(privileges, { table_grant: false, column_grant: false });
      }
      const [acl] = await db`
        select exists (
          select from pg_class c, lateral aclexplode(c.relacl) acl
          where c.oid = 'public.membership_prior_paid_list_revisions'::regclass
            and acl.grantee <> c.relowner
        ) as extra_acl,
        exists (select from pg_attribute
          where attrelid = 'public.membership_prior_paid_list_revisions'::regclass
            and attacl is not null) as column_acl
      `;
      assert.deepEqual(acl, { extra_acl: false, column_acl: false });
      for (const statement of [
        'select list_id from public.membership_prior_paid_list_revisions',
        'update public.membership_prior_paid_list_revisions set digest = digest',
        'delete from public.membership_prior_paid_list_revisions',
        'truncate public.membership_prior_paid_list_revisions',
      ]) {
        await expectPeriodRejection(
          asTenant(runtime, String(home.tenant_id), tx => tx.unsafe(statement)),
          '42501'
        );
      }
      await expectPeriodRejection(
        asTenant(runtime, String(home.tenant_id), tx => insertRevision(tx, revocation(home))),
        '42501'
      );
    } finally {
      await db`drop role ${db(descendant)}`;
    }
  });
});

test('WP-07 B1 accepts the exact prior-paid company list scope', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withPeriodsFixture(async ({ db }) => {
    const company = await seedCompanyRevisionList(db);
    await insertRevision(db, approval(company));
    await insertRevision(db, revocation(company));
    const rows =
      await db`select origin, revision from membership_prior_paid_list_revisions order by revision`;
    assert.deepEqual(
      [...rows],
      [
        { origin: 'prior_paid_company', revision: 1 },
        { origin: 'prior_paid_company', revision: 2 },
      ]
    );
  });
});

test('WP-07 B1 migration refuses a SET-only stepping identity inheriting broad read privileges', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withPeriodsFixture(async ({ db }) => {
    await proveSetOnlyPrivilegeRefusal(db);
  });
});
