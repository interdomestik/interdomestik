// WP-13c slice 1: the map of the command against the migrated database and against the register of
// personal data. A new table, text column or key that nobody decided is red here and stops a run.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

import { privacyMapRows } from '../src/seed-first-build/privacy-baseline-rows';
import { runSequentially } from './in-order';
import { migrateJournalThrough } from './journal-prefix.support';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { register } from './privacy-register.fixture';
import { provePrivacyReadRelease } from './pg/privacy-read-release.proof';
import {
  assertMapRefusal,
  changed,
  openAndReview,
  withoutText,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { quoteIdentifier } from './rls-test-connection';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const own = [
  'privacy_confirmations',
  'privacy_map',
  'privacy_map_links',
  'privacy_request_cases',
  'privacy_requests',
  'privacy_scope_rows',
];
/** The table of the sign-in block, by the name that the register gives it. */
const fence = Object.keys(register).find(name => name.startsWith('member_sign_in'));
const actions: Record<string, string[]> = {
  delete: ['delete', 'delete_confirmed'],
  anonymise: ['erase', 'end', 'record', 'destroy'],
  'by trigger': ['by_trigger'],
  keep: ['keep'],
  none: ['keep'],
};
type Entry = { name: string; holds: string; action: string; readable: boolean; no_key: boolean };

async function sameAsTheRegister(admin: postgres.Sql) {
  const map = await admin<Entry[]>`
    select table_name as name, holds, action, readable, no_key from privacy_map order by 1`;
  assert.deepEqual(
    map.filter(({ holds }) => holds === 'command').map(({ name }) => name),
    own
  );
  for (const { name, holds, action } of map) {
    if (own.includes(name)) continue;
    const entry = Object.hasOwn(register, name) ? register[name] : undefined;
    assert.equal(holds, entry?.holds ?? 'none', name);
    if (entry && holds === 'member') assert.ok(actions[entry.erasure].includes(action), name);
    else assert.equal(action, 'keep', name);
  }
  assert.equal(map.find(({ name }) => name === fence)?.readable, false);
  const members = map.filter(({ holds }) => holds === 'member');
  assert.equal(members.length, 112);
  // The existing readable entries keep their count. The four proof relations are closed here.
  assert.equal(members.filter(({ no_key }) => no_key).length, 53);
  assert.deepEqual(
    members.filter(({ name, readable }) => !readable && name !== fence).map(({ name }) => name),
    [
      'claim_correspondence_dispatch_files',
      'claim_correspondence_dispatch_proofs',
      'claim_correspondence_observations',
      'claim_document_upload_times',
      'claim_inbound_object_verifications',
      'claim_inbound_upload_decisions',
      'pilot_role_roster_approvals',
    ]
  );
  const exposed = await admin`
    select r.rolname, t.name from pg_roles r
    cross join unnest(array['claim_correspondence_dispatch_files', 'claim_correspondence_dispatch_proofs',
      'claim_correspondence_observations', 'claim_document_upload_times']) as t(name)
    where r.rolname in ('interdomestik_privacy_owner', 'interdomestik_privacy_lookup',
      'interdomestik_privacy_operator', 'interdomestik_privacy_approver')
      and has_any_column_privilege(r.oid, to_regclass('public.' || t.name), 'SELECT')`;
  assert.deepEqual([...exposed], []);
}

async function keysAndStepsHold(admin: postgres.Sql) {
  const loose = await admin`
    select m.table_name from privacy_map m where m.readable and not exists (
      select from pg_index i where i.indrelid = to_regclass(format('public.%I', m.table_name))
        and i.indisunique and i.indpred is null and m.key_columns @> array(
          select a.attname::text from unnest(i.indkey::int2[]) k join pg_attribute a
            on a.attrelid = i.indrelid and a.attnum = k and a.attnotnull)
        and cardinality(m.key_columns) = i.indnkeyatts)`;
  assert.deepEqual([...loose], [], 'the key of a table must be unique and never empty');
  const early = await admin`
    select l.table_name, l.parent_table from privacy_map_links l join privacy_map c using (table_name)
    join privacy_map p on p.table_name = l.parent_table
    where p.step >= c.step or cardinality(p.key_columns) <> 1`;
  assert.deepEqual([...early], [], 'a parent has one key and is selected before its children');
  const settings = await admin`
    select p.proname, setting from pg_proc p cross join lateral unnest(p.proconfig) setting
    where p.pronamespace = 'public'::regnamespace and left(p.proname, 8) = 'privacy_'
      and split_part(setting, '=', 1) not in ('search_path', 'row_security', 'lock_timeout')
      and not (p.oid in ('public.privacy_approve(text,text,text,text[])'::regprocedure,
        'public.privacy_export(text)'::regprocedure) and lower(setting) = 'timezone=utc')`;
  assert.deepEqual([...settings], [], 'the release login may not put its own setting in a header');
  const kinds = await admin<{ type: string }[]>`
    select e.enumlabel as type from pg_enum e where e.enumtypid = 'document_entity_type'::regtype
      and not exists (select from privacy_map m join privacy_map d on d.table_name = 'documents'
        where e.enumlabel = any (m.entity_names) and m.step < d.step)`;
  assert.deepEqual([...kinds], [], 'each kind of document must lead to its parent');
}

async function anUnknownPartStopsTheRun(t: TestContext, bench: Bench) {
  const { admin } = bench;
  const { number } = await openAndReview(bench);
  const cases: [string, string, string, string[]][] = [
    [
      'create table office_visits (id text)',
      'drop table office_visits',
      'office_visits',
      ['table'],
    ],
    [
      'alter table claim add column witness text',
      'alter table claim drop column witness',
      'claim',
      ['text column'],
    ],
    [
      `update privacy_map set no_key = true where table_name = 'policies'`,
      `update privacy_map set no_key = false where table_name = 'policies'`,
      'policies',
      ['member key'],
    ],
    [
      'alter table member_counters add column subject text references subscriptions (id)',
      'alter table member_counters drop column subject',
      'member_counters',
      ['text column', 'unread foreign key'],
    ],
    [
      'alter table member_counters add column subject text references "user" (id)',
      'alter table member_counters drop column subject',
      'member_counters',
      ['text column', 'unread foreign key'],
    ],
    [
      'alter table claim add constraint privacy_test_unknown_fk foreign key (title) references "user" (email) not valid',
      'alter table claim drop constraint privacy_test_unknown_fk',
      'claim',
      ['member foreign key'],
    ],
    [
      'alter table claim_inbound_object_verifications add column private_note text',
      'alter table claim_inbound_object_verifications drop column private_note',
      'claim_inbound_object_verifications',
      ['text column'],
    ],
    [
      "delete from privacy_map where table_name = 'notification_delivery_outcomes'",
      `insert into privacy_map (table_name, holds, action, readable, no_key, step, key_columns, entity_names, text_columns)
        values ('notification_delivery_outcomes', 'none', 'keep', false, false, 0, '{}', '{}', '{tenant_id,kind,channel,state,cause_code}')`,
      'notification_delivery_outcomes',
      ['table'],
    ],
  ];
  await runSequentially(cases, async ([change, back, table, gaps]) => {
    await t.test(change, () =>
      changed(admin, change, back, () => assertMapRefusal(bench, number, table, gaps))
    );
  });
  await t.test('0132: removing the upload stamp FK classification stops the command', () =>
    withoutText(
      admin,
      'public.privacy_map_gaps()',
      "('claim_document_upload_times', '{tenant_id,document_id}', 'claim_documents', '{tenant_id,id}'),",
      '',
      () => assertMapRefusal(bench, number, 'claim_document_upload_times', ['unread foreign key'])
    )
  );
  assert.deepEqual([...(await admin`select * from privacy_map_gaps()`)], []);
}

test('the map knows each table, text column and member key', async t => {
  await withPrivacyBench(t, 'privacy_map', async bench => {
    await t.test('the map says what the register says', () => sameAsTheRegister(bench.admin));
    await t.test('0134: the installed text inventory matches the first-build seed', async () => {
      const tables = ['privacy_confirmations', 'privacy_requests'];
      const installed = await bench.admin`
        select * from public.privacy_map where table_name in ${bench.admin(tables)} order by table_name`;
      assert.deepEqual(
        [...installed],
        privacyMapRows.filter(row => tables.includes(String(row.table_name)))
      );
    });
    await t.test('keys are unique and parents come first', () => keysAndStepsHold(bench.admin));
    await t.test('30: an unknown table, column or key stops the run', child =>
      anUnknownPartStopsTheRun(child, bench)
    );
    await t.test('60: the tables without a sure key are named on each request', async () => {
      const { lines } = await openAndReview(bench);
      assert.equal(lines.filter(({ item }) => item === 'no_key').length, 48);
    });
  });
});

test('42: the default grants of a provider reach nothing of the command', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase('privacy_provider', async admin => {
    const roles = ['anon', 'authenticated', 'service_role'];
    const present = await admin<{ name: string }[]>`
      select rolname::text as name from pg_roles where rolname in ${admin(roles)}`;
    const made = roles.filter(role => !present.some(({ name }) => name === role));
    await runSequentially(made, async role => {
      await admin.unsafe(`create role ${quoteIdentifier(role)} nologin nosuperuser nobypassrls`);
    });
    try {
      await migrateJournalThrough(admin, migrations, '0129_office_registration');
      await admin.unsafe(`
        alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
        alter default privileges in schema public grant all on functions to anon, authenticated, service_role`);
      await migrateJournal(admin, migrations);
      const reach = await admin`
        select r.rolname, c.relname from pg_roles r cross join pg_class c
        where r.rolname in ${admin(roles)} and c.relnamespace = 'public'::regnamespace
          and left(c.relname, 8) = 'privacy_' and c.relkind = 'r'
          and (has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
        union all
        select r.rolname, p.proname from pg_roles r cross join pg_proc p
        where r.rolname in ${admin(roles)} and p.pronamespace = 'public'::regnamespace
          and left(p.proname, 8) = 'privacy_' and has_function_privilege(r.oid, p.oid, 'EXECUTE')`;
      assert.deepEqual([...reach], []);
    } finally {
      await runSequentially(made, async role => {
        await admin.unsafe(`drop owned by ${quoteIdentifier(role)}`);
        await admin.unsafe(`drop role ${quoteIdentifier(role)}`);
      });
    }
  });
});

test('B: pre-existing role membership is permitted only for the migration principal', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  const sql = readFileSync(
    new URL('../drizzle/0130_wp13c_privacy_requests.sql', import.meta.url),
    'utf8'
  );
  await withScratchDatabase('privacy_admission', async admin => {
    await migrateJournalThrough(admin, migrations, '0129_office_registration');
    const rollback = new Error('roll back the admission fixture and its roles');
    await assert.rejects(
      admin.begin(async tx => {
        const roles = ['owner', 'lookup', 'operator', 'approver'].map(
          capability => `interdomestik_privacy_${capability}`
        );
        const outsider = quoteIdentifier(`privacy_outsider_${randomUUID()}`);
        await tx.unsafe(`create role ${outsider} nologin`);
        await runSequentially(roles, async name => {
          const role = quoteIdentifier(name);
          const [existing] = await tx`select 1 from pg_roles where rolname = ${name}`;
          if (!existing) await tx.unsafe(`create role ${role} nologin noinherit nobypassrls`);
          await tx.unsafe(`grant ${role} to current_user with inherit false, set true`);
          await assert.rejects(
            tx.savepoint(async isolated => {
              await isolated.unsafe(`grant ${role} to ${outsider} with inherit false, set true`);
              await isolated.unsafe(sql);
            }),
            { message: 'Privacy command privilege rejected' }
          );
        });
        await tx.unsafe(sql);
        const [{ members }] = await tx<{ members: number }[]>`
        select count(*)::int as members from pg_auth_members where member = current_user::regrole
          and roleid in (select oid from pg_roles where rolname in ${admin(roles)})`;
        assert.equal(members, roles.length);
        throw rollback;
      }),
      rollback
    );
  });
});

test('0131 applies as a restricted release login and rejects pre-existing excess privileges', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase('privacy_release', admin => provePrivacyReadRelease(admin, migrations));
});
