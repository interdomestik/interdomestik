// WP-13c slice 1 on a real database: who may call the two functions, and when they refuse. The
// numbers are the cases of the design's tests.md.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { bindPrivacyInputs, fixedPrivacyQuery } from './privacy-request-call.fixture';
import {
  add,
  changed,
  countOf,
  openAndReview,
  openText,
  other,
  requestOf,
  review,
  withPrivacyBench,
  type Bench,
  type Line,
  type Request,
} from './privacy-request.fixture';
import { neighbour, subject, tenant } from './privacy-rights.fixture';
import {
  matchesTheFixedExportPartNames,
  ownerLocksStayScoped,
  protectedGrantSourcesStayClosed,
  rejectsTheSamePerson,
  rejectsUnapprovedLogins,
} from './privacy-request-approval.proofs';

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
    'interdomestik_privacy_approver privacy_approve',
    'interdomestik_privacy_approver privacy_record_role_check',
    'interdomestik_privacy_approver privacy_record_role_check',
    'interdomestik_privacy_approver privacy_review',
    'interdomestik_privacy_operator privacy_export',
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
  await refused(review(operator, 'no-such-request'), 'P1301', 'REQUEST_STATE');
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
      await refused(review(bench.operator, named.number), 'P1309');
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
  await bench.commandConnection.operator(
    () => {},
    async client => {
      await client.unsafe(`
      set privacy.tenant = '${other.tenant}'; set privacy.request = 'another';
      set app.current_tenant_id = '${other.tenant}'; set app.current_access_tenant_id = '${other.tenant}';
      set app.current_actor_role = 'tenant_admin';
      create temp table privacy_requests (id text, tenant_id text);
      create temp table "user" (id text, tenant_id text, email text, role text);
      set search_path = pg_temp, public`);
      // The open point carries the number of the scope, and this is the next one.
      const rows = (lines: readonly Line[]) => lines.filter(({ item }) => item !== 'open_point');
      await bindPrivacyInputs(client, { request: plain.number });
      const result = await client.unsafe<Line[]>(fixedPrivacyQuery('review')).simple();
      assert.deepEqual(rows(result), rows(plain.lines));
      assert.deepEqual(
        [...(await client`select current_setting('privacy.tenant') as value`)],
        [{ value: other.tenant }]
      );
    }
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

test('two people with a privacy role may ask, under conditions', async t => {
  await withPrivacyBench(t, 'privacy_access', async bench => {
    const steps: [string, (bench: Bench) => Promise<void>][] = [
      ['27: nobody else reaches a function or a table', refusesOtherPeople],
      ['27: a request that does not name one member is refused', refusesWrongRequests],
      ['27: an open case is for a copy only', openCaseIsForACopyOnly],
      ['11 (b), 20, 33: the session must be plain', refusesTheWrongSession],
      ['28: the settings and tables of the caller change nothing', ignoresTheCallersSettings],
      ['one tenant at a time', seesOneTenant],
    ];
    await runSequentially(steps, async ([name, step]) => {
      await t.test(name, () => step(bench));
    });
  });
});

test('approval and export are callable only by the designated roles', async t => {
  await withPrivacyBench(t, 'privacy_entry_grants', rejectsUnapprovedLogins);
});

test('the same personal login cannot approve its request or export its approval', async t => {
  await withPrivacyBench(t, 'privacy_same_login', rejectsTheSamePerson);
});

test('the approval lock reaches its own account and admits no product mutation', async t => {
  await withPrivacyBench(t, 'privacy_lock_rights', ownerLocksStayScoped);
});

test('the explicit grant key is enforced and protected sources stay closed', async t => {
  await withPrivacyBench(t, 'privacy_grant_sources', protectedGrantSourcesStayClosed);
});

test('the copy names the fixed runbook parts, files and notices', async t => {
  await withPrivacyBench(t, 'privacy_copy_parts', matchesTheFixedExportPartNames);
});

test('at migration 0130, the command reads no product table', async t => {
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
