import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import {
  importDomain,
  runtimePid,
  waitUntilBlocked,
  withDomainPools,
} from './claim-correspondence-domain.fixture';
import { withRuntime } from './claim-correspondence-runtime.fixture';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import {
  finishClearedCommand,
  record,
  steps,
  withCommand,
  type ChallengeRequest,
  type Step,
} from './privacy-request-challenge.proofs';
import { reviewDigestOf } from './privacy-request-digest.proofs';
import { openAndReview, withPrivacyBench, type Bench } from './privacy-request.fixture';
import { branch, staff, subject, tenant } from './privacy-rights-persons.fixture';

type Send = (typeof import('../../domain-claims/src/claims/send-message'))['sendMessageDbCore'];
const refusal = { ok: false, code: 'P1318', message: 'RESULT_CHANGED' };

function reply(send: Send) {
  const principal = { userId: staff, role: 'staff', branchId: branch };
  return send({
    authority: mintTestTenantAuthority(tenant, principal),
    session: { user: { id: staff, role: 'staff', tenantId: tenant, branchId: branch } },
    claimId: subject.case,
    content: 'Synthetic public staff reply',
    requestHeaders: new Headers(),
  });
}

const waitForReply = (bench: Bench, pid: number) =>
  waitUntilBlocked(bench.admin, () => runtimePid(bench.admin, pid), pid);

async function commandFirst(bench: Bench, step: Step, request: ChallengeRequest, send: Send) {
  let spent = '';
  await withCommand(bench, step, request, async ({ pid, challenge, finished }) => {
    spent = await challenge;
    const writer = reply(send);
    try {
      await Promise.race([
        waitForReply(bench, pid),
        writer.then(() => assert.fail('Staff reply did not wait for the account lock')),
      ]);
      assert.equal(
        await record(bench.approver, request.number, step, spent, 0),
        'ROLE_CHECK_CLEAR'
      );
      assert.deepEqual(await finished, refusal);
    } finally {
      await bench.admin`select pg_cancel_backend(${pid})`;
      assert.equal((await writer).success, true);
    }
  });
  await withCommand(bench, step, request, async ({ challenge, finished }) => {
    const fresh = await challenge;
    assert.notEqual(fresh, spent);
    await record(bench.approver, request.number, step, spent, 0);
    assert.equal(await Promise.race([finished, delay(150, 'waiting')]), 'waiting');
    assert.equal(await record(bench.approver, request.number, step, fresh, 0), 'ROLE_CHECK_CLEAR');
    assert.deepEqual(await finished, refusal);
  });
}

async function writerFirst(bench: Bench, step: Step, request: ChallengeRequest, send: Send) {
  const barrier = Promise.withResolvers<number>();
  const release = Promise.withResolvers<void>();
  const held = bench.second.begin(async tx => {
    await tx`lock table public.claim_messages in share mode`;
    const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    barrier.resolve(pid);
    await release.promise;
  });
  void held.catch(barrier.reject);
  const blocker = await barrier.promise;
  const writer = reply(send);
  try {
    const writerPid = await Promise.race([
      waitForReply(bench, blocker),
      writer.then(() => assert.fail('Staff reply did not reach its insert')),
    ]);
    await withCommand(bench, step, request, async ({ pid, challenge, finished }) => {
      await waitUntilBlocked(bench.admin, () => Promise.resolve(pid), writerPid);
      release.resolve();
      await held;
      assert.equal((await writer).success, true);
      assert.equal(
        await record(bench.approver, request.number, step, await challenge, 0),
        'ROLE_CHECK_CLEAR'
      );
      assert.deepEqual(await finished, refusal);
    });
  } finally {
    release.resolve();
    await held;
    await writer;
  }
}

async function readyRequest(bench: Bench, step: Step, cases: string[] = []) {
  const { lines, number } = await openAndReview(bench, { cases });
  const request = {
    number,
    email: subject.email,
    user: subject.user,
    tenant,
    reviewDigest: reviewDigestOf(lines),
  };
  if (step === 'export') {
    assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  }
  return request;
}

async function assertRefusedState(bench: Bench, step: Step, request: ChallengeRequest) {
  await assertNoReceipt(bench.admin, request.number);
  const [row] = await bench.admin`select state from privacy_requests where id = ${request.number}`;
  assert.equal(row.state, step === 'approve' ? 'open' : 'approved');
}

async function holdsRowBeforeAccount(bench: Bench, step: Step, table: string, id: string) {
  const request = await readyRequest(bench, step);
  await withCommand(bench, step, request, async ({ pid, challenge, finished }) => {
    const nonce = await challenge;
    const locked = Promise.withResolvers<number>();
    const writer = bench.second.begin(async tx => {
      const [{ writer_pid }] = await tx<{ writer_pid: number }[]>`
        select pg_backend_pid() as writer_pid from ${tx(table)}
        where tenant_id = ${tenant} and id = ${id} for update`;
      locked.resolve(writer_pid);
      await tx`select id from public."user" where tenant_id = ${tenant} and id = ${subject.user} for share`;
    });
    void writer.catch(locked.reject);
    try {
      const writerPid = await locked.promise;
      await waitUntilBlocked(bench.admin, () => Promise.resolve(writerPid), pid);
      assert.equal(
        await record(bench.approver, request.number, step, nonce, 0),
        'ROLE_CHECK_CLEAR'
      );
      assert.deepEqual(await finished, refusal);
    } finally {
      await bench.admin`select pg_cancel_backend(${pid})`;
      await writer;
    }
  });
  await assertRefusedState(bench, step, request);
}

export async function provesOtherWriterLocks(t: TestContext) {
  await withPrivacyBench(t, 'privacy_product_locks', async bench => {
    const notice = 'privacy-lock-renewal-notice';
    const subscription = subject.user + '-sub';
    await bench.admin`insert into public.membership_renewal_notices
      (id, tenant_id, member_user_id, subscription_id, period_end)
      values (${notice}, ${tenant}, ${subject.user}, ${subscription}, current_date + 30)`;
    for (const [table, id] of [
      ['subscriptions', subscription],
      ['support_handoffs', subject.user + '-help'],
      ['membership_renewal_notices', notice],
    ]) {
      for (const step of steps) {
        await t.test(`${step}: refuses a held ${table} row`, () =>
          holdsRowBeforeAccount(bench, step, table, id)
        );
      }
    }
  });
}

async function proveReply(t: TestContext, step: Step, race: typeof commandFirst) {
  await withPrivacyBench(t, 'privacy_staff_reply', async bench => {
    await bench.admin`update claim set "staffId" = ${staff}, branch_id = ${branch} where id = ${subject.case}`;
    const request = await readyRequest(bench, step, [subject.case]);
    await withRuntime(
      bench.admin,
      ({ admin, runtime }) =>
        withDomainPools(admin, runtime, async () => {
          const { sendMessageDbCore } = await importDomain<{ sendMessageDbCore: Send }>(
            '/claims/send-message'
          );
          await race(bench, step, request, sendMessageDbCore);
        }),
      1,
      true
    );
    await assertRefusedState(bench, step, request);
  });
}

export async function provesPublicReplyOrder(t: TestContext) {
  for (const step of steps) {
    await t.test(`${step}: command reaches account first; reply keeps claim`, sub =>
      proveReply(sub, step, commandFirst)
    );
    await t.test(`${step}: reply reaches account first and commits`, sub =>
      proveReply(sub, step, writerFirst)
    );
  }
}
