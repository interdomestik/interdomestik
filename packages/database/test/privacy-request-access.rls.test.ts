// WP-13c slice 1 on a real database: who may call the two functions, and when they refuse. The
// numbers are the cases of the design's tests.md.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { register } from './privacy-register.fixture';
import {
  add,
  changed,
  countOf,
  openAndReview,
  openText,
  other,
  requestOf,
  review,
  reviewText,
  withPrivacyBench,
  type Bench,
  type Line,
  type Request,
} from './privacy-request.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';
import { quoteSqlLiteral } from './rls-test-connection';

const closed = [
  'claim_inbound_object_verifications',
  'claim_inbound_upload_decisions',
  // The sign-in block, by the name that the register gives it.
  ...Object.keys(register).filter(name => name.startsWith('member_sign_in')),
  'pilot_role_binding',
  'pilot_role_delegations',
  'pilot_role_receipts',
  'pilot_role_roster_approvals',
  'user_roles',
];
const refused = (work: Promise<unknown>, code: string, message?: string) =>
  assert.rejects(work, (error: postgres.PostgresError) => {
    assert.equal(error.code, code, error.message);
    if (message !== undefined) assert.equal(error.message.trim(), message);
    assert.equal(error.detail, undefined);
    return true;
  });
const denied = '42501';
const requests = async (admin: postgres.Sql) =>
  (await admin<{ n: number }[]>`select count(*)::int as n from privacy_requests`)[0].n;

async function refusesOtherPeople({ admin, operator, approver }: Bench) {
  await refused(approver.unsafe(openText(requestOf())), denied);
  const [{ callable }] = await admin<{ callable: string[] }[]>`
    select array_agg(r.rolname || ' ' || p.proname order by r.rolname, p.proname) as callable
    from pg_roles r cross join pg_proc p
    where p.pronamespace = 'public'::regnamespace and left(p.proname, 8) = 'privacy_'
      and not r.rolsuper and p.proowner <> r.oid and r.rolname !~ '^privacy_(operator|approver)_'
      and has_function_privilege(r.oid, p.oid, 'EXECUTE')`;
  assert.deepEqual(callable, [
    'interdomestik_privacy_approver privacy_record_role_check',
    'interdomestik_privacy_approver privacy_review',
    'interdomestik_privacy_operator privacy_open',
    'interdomestik_privacy_operator privacy_review',
    'interdomestik_privacy_owner privacy_file_holders',
    'interdomestik_privacy_owner privacy_policy_runs',
    'interdomestik_privacy_owner privacy_unassigned',
    'interdomestik_privacy_owner privacy_verification_keys',
  ]);
  const tables = ['privacy_requests', 'privacy_scope_rows', 'privacy_map', '"user"', 'claim'];
  await runSequentially(tables, async table => {
    await refused(operator.unsafe(`select * from public.${table}`), denied);
    await refused(approver.unsafe(`select * from public.${table}`), denied);
  });
}

async function refusesWrongRequests(bench: Bench) {
  const { admin, operator } = bench;
  const before = await requests(admin);
  const wrong: [Partial<Request>, string, string][] = [
    [{ tenant, user: other.user, email: 'namesake@example.invalid' }, 'P1306', 'IDENTITY'],
    [{ tenant: other.tenant }, 'P1306', 'IDENTITY'],
    [{ email: neighbour.email }, 'P1306', 'IDENTITY'],
    [
      { user: 'privacy-test-staff', email: 'privacy-test-staff@example.invalid' },
      'P1307',
      'STAFF_ACCOUNT',
    ],
    [{ cases: [neighbour.case] }, 'P1309', 'CASE_NOT_CLOSED_OR_NOT_THEIRS'],
    [{ kind: 'all' }, 'P1301', 'REQUEST_STATE'],
    [{ number: ' ' }, 'P1301', 'REQUEST_STATE'],
  ];
  await runSequentially(wrong, ([values, code, message]) =>
    refused(operator.unsafe(openText(requestOf(values))), code, message)
  );
  assert.equal(await requests(admin), before);
  await refused(operator.unsafe(reviewText('no-such-request')), 'P1301', 'REQUEST_STATE');
  const { number } = await openAndReview(bench);
  await refused(operator.unsafe(openText(requestOf({ number }))), 'P1301', 'REQUEST_STATE');
}

async function openCaseIsForACopyOnly(bench: Bench) {
  const state = (value: string, recovery: string) =>
    `update claim set case_lifecycle_state = '${value}', recovery_lifecycle_state = '${recovery}'
      where id = '${subject.case}'`;
  const named = await openAndReview(bench, { kind: 'erase', cases: [subject.case] });
  await changed(
    bench.admin,
    state('evaluation', 'not_started'),
    state('resolved', 'resolved'),
    async () => {
      const copy = await openAndReview(bench, { cases: [subject.case] });
      assert.equal(countOf(copy.lines, 'erase', 'claim'), 1);
      const erasure = requestOf({ kind: 'erase', cases: [subject.case] });
      await refused(bench.operator.unsafe(openText(erasure)), 'P1309');
      // Opened while the case was closed, looked at after it was opened again.
      await refused(bench.operator.unsafe(reviewText(named.number)), 'P1309');
    }
  );
}

async function refusesTheWrongSession({ operator }: Bench) {
  const session = async (setting: string, value: string, code: string, message: string) => {
    await operator.unsafe(`set ${setting} = ${value}`);
    await refused(operator.unsafe(openText(requestOf())), code, message);
    await operator.unsafe(`reset ${setting}`);
  };
  await session('default_transaction_isolation', "'repeatable read'", 'P1303', 'ISOLATION');
  await session('auto_explain.log_nested_statements', 'on', 'P1305', 'LOGGING');
  await refused(
    operator.begin(async tx => {
      await tx.unsafe('select 1');
      await tx.unsafe(openText(requestOf()));
    }),
    'P1304',
    'OPEN_TRANSACTION'
  );
}

async function ignoresTheCallersSettings(bench: Bench) {
  const plain = await openAndReview(bench);
  await bench.operator.unsafe(`
    set privacy.tenant = '${other.tenant}'; set privacy.request = 'another';
    set app.current_tenant_id = '${other.tenant}'; set app.current_access_tenant_id = '${other.tenant}';
    set app.current_actor_role = 'tenant_admin';
    create temp table privacy_requests (id text, tenant_id text);
    create temp table "user" (id text, tenant_id text, email text, role text);
    set search_path = pg_temp, public`);
  // The open point carries the number of the scope, and this is the next one.
  const rows = (lines: readonly Line[]) => lines.filter(({ item }) => item !== 'open_point');
  assert.deepEqual(rows(await review(bench.operator, plain.number)), rows(plain.lines));
  assert.deepEqual(
    [...(await bench.operator`select current_setting('privacy.tenant') as value`)],
    [{ value: other.tenant }]
  );
}

/** R-06: also a row policy for everybody does not show the command a row of another tenant. */
async function seesOneTenant({ admin }: Bench) {
  const [{ tables }] = await admin<{ tables: string[] }[]>`
    select array_agg(m.table_name order by m.table_name) as tables from privacy_map m
    join pg_attribute a on a.attrelid = to_regclass(format('public.%I', m.table_name))
      and a.attname = 'tenant_id' where m.readable
      and m.table_name not in ('leads', 'webhook_events')`;
  assert.ok(tables.length > 100, String(tables.length));
  const now = new Date().toISOString();
  await add(admin, [
    'session',
    {
      id: 'session-abroad',
      token: randomUUID(),
      userId: other.user,
      expiresAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ]);
  await changed(
    admin,
    `create policy everybody on "user" for select to public using (true);
      create policy everybody on claim for select to public using (true)`,
    'drop policy everybody on "user"; drop policy everybody on claim',
    () =>
      admin.begin(async tx => {
        await tx`set local role interdomestik_privacy_owner`;
        await tx`select set_config('privacy.tenant', ${tenant}, true)`;
        const seen: Record<string, number> = {};
        await runSequentially(tables, async table => {
          const [row] = await tx<{ mine: number; others: number }[]>`
            select count(*) filter (where tenant_id = ${tenant})::int as mine,
              count(*) filter (where tenant_id is distinct from ${tenant})::int as others
            from public.${tx(table)}`;
          assert.equal(row.others, 0, table);
          seen[table] = row.mine;
        });
        assert.equal(seen.user, 4);
        assert.equal(seen.claim, 2);
        // A session has no tenant of its own; it is seen through its account.
        const sessions = await tx`select id from public.session order by id`;
        assert.deepEqual(
          sessions.map(({ id }) => id),
          [`${neighbour.user}-session`, `${subject.user}-session`]
        );
      })
  );
}

async function leavesClosedTablesClosed(bench: Bench) {
  const { lines } = await openAndReview(bench);
  const named = lines.filter(({ item }) => item === 'not_read');
  assert.deepEqual(
    named
      .filter(({ name }) => closed.includes(name))
      .map(({ name, n }) => [name, n])
      .sort(),
    closed.map(name => [name, null]).sort()
  );
  const refs = await bench.admin<{ name: string }[]>`
    select distinct m.table_name as name from public.privacy_map m
    join pg_constraint k on k.conrelid = to_regclass(format('public.%I', m.table_name))
    where not m.readable and m.holds <> 'command' and k.contype = 'f'
      and k.confrelid = 'public."user"'::regclass order by 1`;
  assert.deepEqual(
    // PostgreSQL sorts names under the database collation. Compare both lists in the same order.
    named.map(({ name }) => name).sort(),
    [...new Set([...closed, ...refs.map(row => row.name)])].sort()
  );
  assert.ok(named.every(({ n, facts }) => n === null && facts === null));
  const reach = await bench.admin<{ relname: string }[]>`
    select c.relname from pg_class c cross join pg_roles r
    where left(r.rolname::text, 22) = 'interdomestik_privacy_' and c.relname in ${bench.admin(closed)}
      and c.relnamespace = 'public'::regnamespace
      and has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')`;
  assert.deepEqual([...reach], []);
}

async function errorsDoNotReturnStoredValues(bench: Bench) {
  const { admin, operator, approver } = bench;
  const { number } = await openAndReview(bench);
  const marker = 'synthetic-private-marker';
  const check = (work: Promise<unknown>) =>
    assert.rejects(work, (error: postgres.PostgresError) => {
      assert.equal(error.code, 'P1399');
      assert.equal(error.message.trim(), 'FAILED 22000');
      assert.equal(error.detail, undefined);
      assert.equal(error.hint, undefined);
      assert.equal(error.schema_name, undefined);
      assert.equal(error.table_name, undefined);
      assert.equal(error.column_name, undefined);
      assert.equal(error.type_name, undefined);
      assert.equal(error.constraint_name, undefined);
      assert.equal(error.internal_query, undefined);
      assert.ok(!error.where?.includes(marker));
      return true;
    });
  await changed(
    admin,
    `create function test_privacy_entry_error() returns trigger language plpgsql as $$
        begin
          raise exception using errcode = '22000', message = '${marker}', detail = '${marker}',
            hint = '${marker}', schema = '${marker}', table = '${marker}', column = '${marker}',
            datatype = '${marker}', constraint = '${marker}';
        end;
        $$;
      create trigger test_privacy_entry_error before insert or update on privacy_requests
        for each row execute function test_privacy_entry_error()`,
    'drop trigger test_privacy_entry_error on privacy_requests; drop function test_privacy_entry_error()',
    async () => {
      await check(operator.unsafe(openText(requestOf())));
      await check(operator.unsafe(reviewText(number)));
      // Like the other entries, submit one simple-protocol statement as in psql.
      await check(
        approver.unsafe(`select public.privacy_record_role_check(${quoteSqlLiteral(number)}, 1, 1)`)
      );
    }
  );
}

async function grantsCoverOnlyReadingDependencies(bench: Bench) {
  const { admin } = bench;
  const owner = 'interdomestik_privacy_owner';
  const lookup = 'interdomestik_privacy_lookup';
  const removed: [string, string, string[]][] = [
    [owner, 'leads', ['id', 'tenant_id']],
    [owner, 'webhook_events', ['id', 'tenant_id']],
    [owner, 'case_scoped_access_grants', ['access_tenant_id']],
    [owner, 'claim_documents', ['access_tenant_id']],
    [owner, 'claim_escalation_agreements', ['access_tenant_id']],
    [owner, 'claim_recovery_no_fee_evidence', ['access_tenant_id']],
    [owner, 'claim_transition_evidence', ['access_tenant_id']],
    [owner, 'domain_events', ['access_tenant_id']],
    [owner, 'free_start_drafts', ['access_tenant_id']],
    [owner, 'membership_cash_hand_ins', ['legal_entity_id']],
    [owner, 'membership_payment_reconciliations', ['legal_entity_id']],
    [owner, 'membership_payment_settlements', ['legal_entity_id']],
    [owner, 'sponsor_contract_year_seats', ['legal_entity_id']],
    [owner, 'membership_import_lists', ['source_key', 'sponsor_id']],
    [owner, 'membership_import_rows', ['list_id']],
    [
      owner,
      'membership_office_cash_close_items',
      ['business_date', 'legal_entity_id', 'office_id'],
    ],
    [owner, 'membership_payments', ['channel', 'office_id']],
    [owner, 'office_agent_contact_requests', ['office_branch_id']],
    [lookup, 'claim', ['id', 'tenant_id', 'access_tenant_id']],
    [lookup, 'claim_authorities', ['claim_id']],
    [lookup, 'claim_correspondence_documents', ['claim_id']],
    [lookup, 'claim_documents', ['access_tenant_id']],
    [owner, 'verification', ['value']],
    [owner, 'ai_runs', ['request_json']],
  ];
  await runSequentially(removed, async ([role, table, columns]) => {
    const reachable = await admin`select name from unnest(${columns}::text[]) as c(name)
      where has_column_privilege(${role}, ${'public.' + table}, name, 'SELECT')`;
    assert.deepEqual([...reachable], [], `${role} ${table}`);
  });
  const retained: [string, string, string[]][] = [
    [owner, 'claim', ['id', 'tenant_id', 'access_tenant_id']],
    [owner, 'membership_import_lists', ['id', 'tenant_id', 'legal_entity_id']],
    [owner, 'membership_import_rows', ['id', 'tenant_id', 'legal_entity_id']],
    [owner, 'membership_payments', ['id', 'tenant_id', 'legal_entity_id']],
    [
      owner,
      'membership_office_cash_closes',
      ['office_id', 'legal_entity_id', 'business_date', 'tenant_id'],
    ],
    [lookup, 'verification', ['value']],
    [lookup, 'ai_runs', ['request_json']],
  ];
  await runSequentially(retained, async ([role, table, columns]) => {
    const deniedColumns = await admin`select name from unnest(${columns}::text[]) as c(name)
      where not has_column_privilege(${role}, ${'public.' + table}, name, 'SELECT')`;
    assert.deepEqual([...deniedColumns], [], `${role} ${table}`);
  });
  await openAndReview(bench);
}

test('two people with a privacy role may ask, under conditions', async t => {
  await withPrivacyBench(t, 'privacy_access', async bench => {
    const steps: [string, (bench: Bench) => Promise<void>][] = [
      ['27: nobody else reaches a function or a table', refusesOtherPeople],
      ['27: a request that does not name one member is refused', refusesWrongRequests],
      ['27: an open case is for a copy only', openCaseIsForACopyOnly],
      ['11 (b), 20, 33: the session must be plain', refusesTheWrongSession],
      ['28: the settings and tables of the caller change nothing', ignoresTheCallersSettings],
      ['one tenant at a time', seesOneTenant],
      ['65: closed tables stay closed and are named', leavesClosedTablesClosed],
      ['C: all entry errors sanitize the returned driver fields', errorsDoNotReturnStoredValues],
      [
        'D and proposal: the lookup role alone reads source values and policy subqueries retain their keys',
        grantsCoverOnlyReadingDependencies,
      ],
    ];
    await runSequentially(steps, async ([name, step]) => {
      await t.test(name, () => step(bench));
    });
  });
});

test('as the migration leaves it, the command reads no product table', async t => {
  await withPrivacyBench(
    t,
    'privacy_closed',
    async ({ admin, operator }) => {
      await refused(operator.unsafe(openText(requestOf())), 'P1399', `FAILED ${denied}`);
      const reach = await admin<{ relname: string }[]>`
        select distinct c.relname from pg_class c cross join pg_roles r
        where left(r.rolname::text, 22) = 'interdomestik_privacy_'
          and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
          and left(c.relname, 8) <> 'privacy_'
          and has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')`;
      assert.deepEqual([...reach], []);
      const policies = await admin<{ polname: string }[]>`
        select p.polname from pg_policy p join pg_class c on c.oid = p.polrelid
        cross join lateral unnest(p.polroles) role(id) join pg_roles r on r.oid = role.id
        where left(r.rolname::text, 22) = 'interdomestik_privacy_' and left(c.relname, 8) <> 'privacy_'`;
      assert.deepEqual([...policies], []);
      assert.equal(await requests(admin), 0);
    },
    false
  );
});
