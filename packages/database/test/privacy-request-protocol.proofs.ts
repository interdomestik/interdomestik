import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { waitForLockWaiters } from './exchange-rates-lock.fixture';
import { runSequentially } from './in-order';
import { approvalInputs, assertNoReceipt } from './privacy-request-approval.proofs';
import {
  bindPrivacyInputs,
  fixedPrivacyQuery,
  privacyCall,
  type PrivacyCommand,
  type PrivacyInput,
} from './privacy-request-call.fixture';
import { prepare, record, steps, withCommand, type Step } from './privacy-request-challenge.proofs';
import {
  consumptionLock,
  pauseAtConsumption,
  removeConsumptionPause,
} from './privacy-request-consumption.fixture';
import { deferred } from './privacy-request-deferred.fixture';
import {
  changed,
  digest,
  openAndReview,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { subject } from './privacy-rights.fixture';

async function refusesOtherCallModes(bench: Bench) {
  const { number } = await openAndReview(bench);
  const request = { request: number };
  const finding = { ...request, generation: '1', found: '0' };
  const calls: ReadonlyArray<readonly [PrivacyCommand, PrivacyInput]> = [
    ['review', request],
    ['approve', approvalInputs(number, digest(`${number}:${subject.email}`))],
    ['export', request],
    ['record', finding],
    [
      'recordChallenge',
      { ...finding, step: 'approve', nonce: '00000000-0000-0000-0000-000000000001' },
    ],
  ];
  const refusal = { code: 'P1304', message: 'OPEN_TRANSACTION' };
  await runSequentially(calls, async ([command, inputs]) => {
    const role = command === 'review' || command === 'export' ? 'operator' : 'approver';
    await bench.commandConnection[role](
      () => {},
      async sql => {
        await bindPrivacyInputs(sql, inputs);
        const query = fixedPrivacyQuery(command);
        assert.throws(
          () => fixedPrivacyQuery(`${command}; select 1`),
          /One fixed privacy command/u
        );
        assert.throws(() => fixedPrivacyQuery([command, 'review']), /One fixed privacy command/u);
        await assert.rejects(
          sql.begin(async tx => {
            await tx`select 1`;
            await tx.unsafe(query).simple();
          }),
          refusal
        );
        await assert.rejects(
          sql.begin(async tx => {
            await tx.savepoint(inner => inner.unsafe(query).simple());
          }),
          refusal
        );
        // A driver pipeline carries extended-protocol statements. It cannot run the fixed call.
        const pipelined = await Promise.allSettled([
          sql`select ${1}::integer`,
          sql.unsafe(query + ' where $1::boolean', [true]),
        ]);
        assert.equal(pipelined[0].status, 'fulfilled');
        const result = pipelined[1];
        assert.equal(result.status, 'rejected');
        assert.equal(result.reason?.code, refusal.code);
      }
    );
  });
  await assertNoReceipt(bench.admin, number);
}

async function isolatesOldInputs(bench: Bench) {
  const { number } = await openAndReview(bench);
  let completedPid: number | undefined;
  await privacyCall(
    bench.operator,
    'review',
    { request: number },
    {
      whileRunning: async (pid, pending) => {
        completedPid = pid;
        assert.ok((await pending).length > 0);
      },
    }
  );
  assert.ok(completedPid);
  const [{ active }] = await bench.admin`select exists (
    select from pg_stat_activity where pid = ${completedPid}) as active`;
  assert.equal(active, false);
  await bench.commandConnection.operator(
    () => {},
    async sql => {
      const [{ prior }] = await sql`select current_setting('privacy_input.request', true) as prior`;
      assert.equal(prior, null);
      await assert.rejects(sql.unsafe(fixedPrivacyQuery('review')).simple(), {
        code: 'P1301',
        message: 'REQUEST_STATE',
      });
    }
  );
}

export async function provePrivacyProtocol(t: TestContext) {
  await withPrivacyBench(t, 'privacy_protocol', async bench => {
    await t.test('refuses transactions, savepoints and alternate call modes', () =>
      refusesOtherCallModes(bench)
    );
    await t.test('closes the connection and loses its previous inputs', () =>
      isolatesOldInputs(bench)
    );
  });
}

async function proveDeadlock(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  // This cycle is at clearance consumption, before the product row locks can use NOWAIT.
  await changed(bench.admin, pauseAtConsumption, removeConsumptionPause, () =>
    withCommand(bench, step, request, async ({ pid, challenge, finished }) => {
      const nonce = await challenge;
      const lockHeld = deferred<void>();
      const writer = bench.second.begin(async tx => {
        await tx`set local deadlock_timeout = '10s'`;
        await tx`select pg_advisory_xact_lock(${consumptionLock})`;
        lockHeld.resolve();
        await tx`select id from public."user" where (tenant_id, id) = (${request.tenant}, ${request.user}) for update`;
      });
      void writer.catch(lockHeld.reject);
      try {
        await lockHeld.promise;
        await waitForLockWaiters(bench.admin, pid, 1);
        assert.equal(
          await record(bench.approver, request.number, step, nonce, 0),
          'ROLE_CHECK_CLEAR'
        );
        assert.deepEqual(await finished, { ok: false, code: 'P1399', message: 'FAILED 40P01' });
      } finally {
        await bench.admin`select pg_cancel_backend(${pid})`;
        await writer;
      }
    })
  );
  await assertNoReceipt(bench.admin, request.number);
  const rows = await bench.admin`select state, export_audit_id from public.privacy_requests
    where tenant_id = ${request.tenant} and id = ${request.number}`;
  assert.deepEqual(
    [...rows],
    [{ state: step === 'approve' ? 'open' : 'approved', export_audit_id: null }]
  );
}

export async function provePrivacyLockRefusals(t: TestContext) {
  const { provesOtherWriterLocks, provesPublicReplyOrder } =
    await import('./privacy-request-reply.proof');
  await t.test('ordinary public staff reply survives privacy commands', provesPublicReplyOrder);
  await t.test(
    'privacy commands refuse other rows held before their account',
    provesOtherWriterLocks
  );
  await t.test('an actual clearance-consumption deadlock leaves no receipt', sub =>
    runSequentially(steps, step =>
      sub.test(step, phase =>
        withPrivacyBench(phase, 'privacy_deadlock', bench => proveDeadlock(bench, step))
      )
    )
  );
}
