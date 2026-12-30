// WP-13c slice 1 on a real database: the role of the account is not the whole answer. An explicit
// staff grant is not read by the command, so a named point stays open until a person has looked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids, roleCommand, seedK1, withK1Login } from './k1-role-writer.fixture';
import {
  add,
  changed,
  countOf,
  openAndReview,
  review,
  withPrivacyBench,
  type Bench,
  type Line,
} from './privacy-request.fixture';
import { subject, tenant } from './privacy-rights.fixture';
import { privacyCall } from './privacy-request-call.fixture';
import { rejectsOpenTransactions } from './privacy-request-approval.proofs';
import { proveBothSteps } from './privacy-request-order.proofs';
import { provePrivacyDeadlocks, provePrivacyProtocol } from './privacy-request-protocol.proofs';
import { provePrivacyServerLog } from './privacy-request-log.proofs';

test('the privacy challenge and bound values stay out of the server log', provePrivacyServerLog);

const pointOf = (lines: readonly Line[]) =>
  lines.find(
    ({ item, name }) => item === 'open_point' && name === 'explicit role grants checked by a person'
  )?.facts;

/** What each later step has to call before it takes a scope as confirmed. */
const laterStep = ({ admin }: Bench, number: string) =>
  admin.begin(async tx => {
    await tx`set local role interdomestik_privacy_owner`;
    await tx`select set_config('privacy.request', ${number}, true)`;
    await tx`select set_config('privacy.tenant', ${tenant}, true)`;
    await tx`select public.privacy_use_role_check(${number})`;
  });
const staysShut = (bench: Bench, number: string) =>
  assert.rejects(laterStep(bench, number), { message: 'ROLE_CHECK_OPEN', code: 'P1315' });

async function record(
  client: postgres.Sql,
  number: string,
  scopeRun: number,
  found: number | null
) {
  const [row] = await privacyCall<{ status: string }>(client, 'record', {
    request: number,
    generation: String(scopeRun),
    found: found === null ? '' : String(found),
  });
  return row.status;
}
const stored = async (admin: postgres.Sql, number: string) =>
  (
    await admin<{ by: string; at: string | null; found: number | null; clear: number | null }[]>`
      select roles_checked_by as by, roles_checked_at as at, roles_found as found,
        roles_checked_run as clear from privacy_requests where id = ${number}`
  )[0];
const loginOf = async (client: postgres.Sql) =>
  (await client<{ login: string }[]>`select session_user::text as login`)[0].login;

async function theReviewSaysItIsOpen(bench: Bench) {
  const { number, lines } = await openAndReview(bench);
  assert.deepEqual(pointOf(lines), {
    scopeRun: 1,
    open: true,
    lastCheckedBy: null,
    lastCheckedAt: null,
    lastFound: null,
  });
  assert.ok(lines.some(({ item, name }) => item === 'not_read' && name === 'user_roles'));
  assert.ok(!lines.some(({ item, name }) => item === 'keep' && name === 'user_roles'));
  await staysShut(bench, number);
  await assert.rejects(record(bench.operator, number, 1, 0), { code: '42501' });
}

async function theLatestResultCounts(bench: Bench) {
  const { admin, approver } = bench;
  const { number } = await openAndReview(bench);
  assert.equal(await record(approver, number, 1, 0), 'ROLE_CHECK_CLEAR');
  assert.equal((await stored(admin, number)).clear, 1);
  // A finding stays stored and takes the clearance away, also with the number of another scope.
  assert.equal(await record(approver, number, 7, 1), 'STAFF_ACCOUNT');
  const { by, at, found, clear } = await stored(admin, number);
  assert.deepEqual([by, found, clear], [await loginOf(approver), 1, null]);
  assert.ok(Date.parse(String(at)) > 0);
  await staysShut(bench, number);
  // The count left out is not zero.
  assert.equal(await record(approver, number, 1, 0), 'ROLE_CHECK_CLEAR');
  assert.equal(await record(approver, number, 1, null), 'STAFF_ACCOUNT');
  await staysShut(bench, number);
}

async function oneCheckOpensOneStepOfOneScope(bench: Bench) {
  const { approver, operator } = bench;
  const { number } = await openAndReview(bench);
  assert.equal(await record(approver, number, 1, 0), 'ROLE_CHECK_CLEAR');
  const second = pointOf(await review(operator, number));
  assert.equal(second?.scopeRun, 2);
  assert.equal(second?.open, true);
  assert.equal(second?.lastFound, 0);
  await staysShut(bench, number);
  assert.equal(await record(approver, number, 1, 0), 'SCOPE_CHANGED');
  await staysShut(bench, number);
  assert.equal(await record(approver, number, 2, 0), 'ROLE_CHECK_CLEAR');
  await laterStep(bench, number);
  await staysShut(bench, number);
}

async function theOpenerDoesNotClear(bench: Bench) {
  const { admin, approver } = bench;
  const { number } = await openAndReview(bench);
  await admin`update privacy_requests set opened_by = ${await loginOf(approver)} where id = ${number}`;
  assert.equal(await record(approver, number, 1, 0), 'SAME_LOGIN');
  await staysShut(bench, number);
}

/** Waits until the login waits for a lock; fails when it does not. */
async function waitsForALock(admin: postgres.Sql, login: string) {
  for (let turn = 0; turn < 80; turn += 1) {
    const [{ waits }] = await admin<{ waits: boolean }[]>`select exists (
      select from pg_stat_activity where usename = ${login} and wait_event_type = 'Lock') as waits`;
    if (waits) return;
    await delay(25);
  }
  assert.fail(`${login} does not wait`);
}

async function aFindingDuringAScope(bench: Bench) {
  const { admin, operator, approver, second } = bench;
  const { number } = await openAndReview(bench);
  assert.equal(await record(approver, number, 1, 0), 'ROLE_CHECK_CLEAR');
  // The second connection holds one row that the scope writes, so the scope stops half way.
  let scope: Promise<Line[]> | undefined;
  let finding: Promise<string> | undefined;
  await second.begin(async tx => {
    await tx`select from privacy_scope_rows where request_id = ${number} and table_name = 'user' for update`;
    scope = review(operator, number);
    await waitsForALock(admin, await loginOfActivity(admin, 'operator'));
    finding = record(approver, number, 1, 1);
    await waitsForALock(admin, await loginOfActivity(admin, 'approver'));
  });
  assert.equal(pointOf((await scope) ?? [])?.open, true);
  assert.equal(await finding, 'STAFF_ACCOUNT');
  const { found, clear } = await stored(admin, number);
  assert.deepEqual([found, clear], [1, null]);
  await staysShut(bench, number);
}

async function aFindingOutlastsARolledBackReview(bench: Bench) {
  const { admin, operator, approver } = bench;
  const { number } = await openAndReview(bench);
  assert.equal(await record(approver, number, 1, 0), 'ROLE_CHECK_CLEAR');
  await changed(
    admin,
    `create function test_privacy_review_rollback() returns trigger language plpgsql as $$
      begin
        perform pg_sleep(8);
        raise exception 'forced review rollback';
      end;
      $$;
      create trigger test_privacy_review_rollback after update of scope_run on privacy_requests
      for each row execute function test_privacy_review_rollback()`,
    'drop trigger test_privacy_review_rollback on privacy_requests; drop function test_privacy_review_rollback()',
    async () => {
      const operatorLogin = await loginOf(operator);
      const approverLogin = await loginOf(approver);
      const rolledBack = assert.rejects(review(operator, number), {
        code: 'P1399',
        message: 'FAILED P0001',
      });
      const entered = async () => {
        for (let turn = 0; turn < 80; turn += 1) {
          const [{ sleeps }] = await admin<{ sleeps: boolean }[]>`select exists (
            select from pg_stat_activity where usename = ${operatorLogin} and wait_event = 'PgSleep'
          ) as sleeps`;
          if (sleeps) return;
          await delay(25);
        }
        assert.fail('the review did not sleep while holding the request lock');
      };
      try {
        await entered();
        const finding = record(approver, number, 1, 1).then(
          status => ({ status }),
          error => ({ error })
        );
        await waitsForALock(admin, approverLogin);
        await rolledBack;
        assert.deepEqual(await finding, { status: 'STAFF_ACCOUNT' });
      } finally {
        await rolledBack;
      }
    }
  );
  const [request] = await admin`select scope_run from privacy_requests where id = ${number}`;
  assert.equal(request.scope_run, 1);
  const { found, clear } = await stored(admin, number);
  assert.deepEqual([found, clear], [1, null]);
  await staysShut(bench, number);
}

async function aRevokedLastGrantLeavesAnUnreadReference(bench: Bench) {
  const { admin, url } = bench;
  await seedK1(admin);
  await admin`insert into pilot_role_binding (legacy_role_writers_closed, tenant_id, branch_id)
    values (true, ${ids.pilot}, ${ids.branch})`;
  await withK1Login(admin, url, 'role_call', async command => {
    assert.equal(await roleCommand(command, { role: 'staff' }), true);
    assert.equal(await roleCommand(command, { role: 'staff', operation: 'revoke' }), true);
  });
  const members = await admin`select role from "user" where id = ${ids.member}`;
  assert.deepEqual([...members], [{ role: 'member' }]);
  const versions = await admin`select version from office_operator_role_versions
    where (tenant_id, user_id) = (${ids.pilot}, ${ids.member})`;
  assert.deepEqual([...versions], [{ version: 2 }]);
  const { lines } = await openAndReview(bench, {
    tenant: ids.pilot,
    user: ids.member,
    email: ids.member + '@example.invalid',
  });
  const name = 'office_operator_role_versions';
  assert.deepEqual(
    lines.find(line => line.name === name),
    {
      item: 'not_read',
      name,
      n: null,
      facts: null,
    }
  );
  assert.equal(countOf(lines, 'keep', name), 0);
}

/** The login of the bench with this role; its own connection is busy, so another one looks. */
async function loginOfActivity(admin: postgres.Sql, capability: string) {
  const [{ login }] = await admin<{ login: string }[]>`select usename::text as login
    from pg_stat_activity where datname = current_database() and starts_with(usename, 'privacy_' || ${capability} || '_')`;
  return login;
}

test('through 0133 a member account with a staff grant leaves a named point open', async t => {
  await withPrivacyBench(
    t,
    'privacy_roles',
    async bench => {
      await add(bench.admin, [
        'user_roles',
        { id: 'grant-of-subject', tenant_id: tenant, user_id: subject.user, role: 'staff' },
      ]);
      const steps: [string, (bench: Bench) => Promise<void>][] = [
        [
          '71: the review says that the point is open and the table not read',
          theReviewSaysItIsOpen,
        ],
        ['71: zero and then one is open; a finding is stored', theLatestResultCounts],
        ['71: a check of an earlier scope or step does not count', oneCheckOpensOneStepOfOneScope],
        ['71: the login that opened the request does not clear it', theOpenerDoesNotClear],
        ['71: a finding that comes during a scope', aFindingDuringAScope],
        [
          'a finding survives the old lock timeout and a review rollback',
          aFindingOutlastsARolledBackReview,
        ],
        [
          'revoking the last staff grant leaves a catalogue-listed role version',
          aRevokedLastGrantLeavesAnUnreadReference,
        ],
      ];
      await runSequentially(steps, async ([name, step]) => {
        await t.test(name, () => step(bench));
      });
    },
    '0133_wp11_delivery_outcomes'
  );
});

test('approval and export refuse a session inside an existing transaction or savepoint', t =>
  withPrivacyBench(t, 'privacy_open_transaction', rejectsOpenTransactions));

test('approval and export protect the account through a fresh role check', proveBothSteps);

test(
  'the disposable privacy protocol rejects other call modes and old inputs',
  provePrivacyProtocol
);

test('approval and export refuse a deadlock without committing a receipt', provePrivacyDeadlocks);
