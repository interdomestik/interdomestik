import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { withDisposableClient } from '../src/disposable-client';
import { waitForLockWaiters } from './exchange-rates-lock.fixture';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import {
  prepare,
  record,
  withCommand,
  type ChallengeRequest,
  type Step,
} from './privacy-request-challenge.proofs';
import {
  consumptionLock,
  pauseAtConsumption,
  removeConsumptionPause,
} from './privacy-request-consumption.fixture';
import { changed, type Bench } from './privacy-request.fixture';

async function readThenDisconnect(bench: Bench, request: ChallengeRequest) {
  return withDisposableClient(
    bench.url.toString(),
    { applicationName: 'privacy_custodian' },
    async custodian => {
      const [{ count }] = await custodian<{ count: number }[]>`
        select count(*)::int as count from public.user_roles
        where user_id = ${request.user} and role <> 'member'`;
      return count;
    }
  );
}

export async function provesCustodianDisconnect(bench: Bench, step: Step) {
  const unrecorded = await prepare(bench, step);
  await withCommand(bench, step, unrecorded, async ({ challenge, finished, pid }) => {
    await challenge;
    assert.equal(await readThenDisconnect(bench, unrecorded), 0);
    assert.equal(await Promise.race([finished, delay(150, 'waiting')]), 'waiting');
    const [stored] = await bench.admin`select roles_checked_binding, roles_checked_run
      from public.privacy_requests where id = ${unrecorded.number}`;
    assert.deepEqual(stored, { roles_checked_binding: null, roles_checked_run: null });
    await bench.admin`select pg_cancel_backend(${pid})`;
    assert.equal((await finished).ok, false);
  });
  await assertNoReceipt(bench.admin, unrecorded.number);

  const recorded = await prepare(bench, step);
  await changed(bench.admin, pauseAtConsumption, removeConsumptionPause, () =>
    withCommand(bench, step, recorded, async ({ challenge, finished }) => {
      const nonce = await challenge;
      await bench.second.begin(async tx => {
        const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        await tx`select pg_advisory_xact_lock(${consumptionLock})`;
        await withDisposableClient(
          bench.url.toString(),
          { applicationName: 'privacy_custodian' },
          async custodian => {
            const [{ count }] = await custodian<{ count: number }[]>`
              select count(*)::int as count from public.user_roles
              where user_id = ${recorded.user} and role <> 'member'`;
            assert.equal(count, 0);
            assert.equal(
              await record(bench.approver, recorded.number, step, nonce, count),
              'ROLE_CHECK_CLEAR'
            );
          }
        );
        await waitForLockWaiters(bench.admin, pid, 1);
      });
      // The deliberately invalid digest makes the next validation refuse after clearance.
      const result = await finished;
      assert.equal(result.ok ? undefined : result.message, 'RESULT_CHANGED');
    })
  );
  await assertNoReceipt(bench.admin, recorded.number);
}

export async function reconcilesDisconnectedCommand(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  const initialState = step === 'approve' ? 'open' : 'approved';
  let lostNonce: string | undefined;
  await changed(bench.admin, pauseAtConsumption, removeConsumptionPause, () =>
    withCommand(bench, step, request, async ({ challenge, finished, pid }) => {
      const nonce = await challenge;
      lostNonce = nonce;
      await bench.second.begin(async tx => {
        const [{ pid: latch }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        await tx`select pg_advisory_xact_lock(${consumptionLock})`;
        assert.equal(
          await record(bench.approver, request.number, step, nonce, 0),
          'ROLE_CHECK_CLEAR'
        );
        await waitForLockWaiters(bench.admin, latch, 1);
        await bench.admin`select pg_terminate_backend(${pid})`;
        assert.equal((await finished).ok, false);
      });
    })
  );

  const [requestState] =
    await bench.admin`select state, export_audit_id from public.privacy_requests
    where id = ${request.number}`;
  assert.deepEqual(requestState, { state: initialState, export_audit_id: null });
  await assertNoReceipt(bench.admin, request.number);
  assert.ok(lostNonce);
  await withCommand(bench, step, request, async ({ challenge, finished, pid }) => {
    assert.notEqual(await challenge, lostNonce);
    assert.equal(await Promise.race([finished, delay(150, 'waiting')]), 'waiting');
    await bench.admin`select pg_cancel_backend(${pid})`;
  });
}
