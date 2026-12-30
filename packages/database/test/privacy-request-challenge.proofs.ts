import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type postgres from 'postgres';

import {
  approvalInputs,
  approvedRequestFixture,
  assertNoReceipt,
  type CopyPart,
} from './privacy-request-approval.proofs';
import {
  digest,
  openAndReview,
  other,
  review,
  type Bench,
  type Request,
} from './privacy-request.fixture';
import { privacyCall } from './privacy-request-call.fixture';
import { deferred } from './privacy-request-deferred.fixture';
import { subject, tenant } from './privacy-rights.fixture';

export const steps = ['approve', 'export'] as const;
export type Step = (typeof steps)[number];
export type ChallengeRequest = {
  number: string;
  email: string;
  user: string;
  tenant: string;
  reviewDigest?: string;
  confirmations?: string[];
};
type CommandResult =
  { ok: true; rows: CopyPart[] } | { ok: false; code: string | undefined; message: string };
export type Command = {
  pid: number;
  challenge: Promise<string>;
  finished: Promise<CommandResult>;
};

export async function prepare(bench: Bench, step: Step, values: Partial<Request> = {}) {
  const { number } = await openAndReview(bench, values);
  if (step === 'export') await approvedRequestFixture(bench, number);
  return { number, email: subject.email, user: subject.user, tenant, ...values };
}

function acceptChallenge(
  { message, severity }: postgres.Notice,
  request: ChallengeRequest,
  ready: ReturnType<typeof deferred<string>>
) {
  const nonce = /^PRIVACY_ROLE_CHALLENGE ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/u.exec(
    message
  )?.[1];
  if (!nonce || severity !== 'INFO') return false;
  if (
    [request.number, request.email, request.user, request.tenant].some(value =>
      message.includes(value)
    )
  ) {
    ready.reject(new Error('Challenge disclosed a fixture identity'));
    return true;
  }
  ready.resolve(nonce);
  return true;
}

export async function withCommand(
  bench: Bench,
  step: Step,
  request: ChallengeRequest,
  work: (command: Command) => Promise<void>,
  timeout = '8s',
  observeNotice?: (notice: postgres.Notice) => void
) {
  const notice = deferred<string>();
  const login = step === 'approve' ? bench.approver : bench.operator;
  const inputs =
    step === 'approve'
      ? approvalInputs(
          request.number,
          digest(`${request.number}:${request.email}`),
          request.reviewDigest,
          request.confirmations
        )
      : { request: request.number };
  await privacyCall<CopyPart>(login, step, inputs, {
    timeout,
    onNotice: noticeReceived => {
      if (!acceptChallenge(noticeReceived, request, notice)) observeNotice?.(noticeReceived);
    },
    whileRunning: async (pid: number, pending: Promise<CopyPart[]>) => {
      let completed = false;
      const finished = pending.then<CommandResult, CommandResult>(
        rows => {
          completed = true;
          return { ok: true, rows: step === 'approve' ? [] : rows };
        },
        (error: postgres.PostgresError) => {
          completed = true;
          return { ok: false, code: error.code, message: error.message };
        }
      );
      const challenge = Promise.race([
        notice.promise,
        finished.then(result => {
          throw new Error(
            `Command completed before its challenge (${result.ok ? 'success' : result.code})`
          );
        }),
      ]);
      // Some tests assert that a writer prevents the challenge and then terminate the command.
      void challenge.catch(() => undefined);
      try {
        await work({ pid, challenge, finished });
      } finally {
        if (!completed) await bench.admin`select pg_cancel_backend(${pid})`;
        await finished;
      }
    },
  });
}

export async function record(
  approver: postgres.Sql,
  number: string,
  step: Step,
  nonce: string,
  count: number | null,
  generation = 1
) {
  const [{ status }] = await privacyCall<{ status: string }>(approver, 'recordChallenge', {
    request: number,
    generation: String(generation),
    found: count === null ? '' : String(count),
    step,
    nonce,
  });
  return status;
}

export async function finishClearedCommand(bench: Bench, step: Step, request: ChallengeRequest) {
  const result = deferred<CommandResult>();
  await withCommand(bench, step, request, async ({ challenge, finished }) => {
    assert.equal(
      await record(bench.approver, request.number, step, await challenge, 0),
      'ROLE_CHECK_CLEAR'
    );
    result.resolve(await finished);
  });
  return result.promise;
}

export async function refusesStaleBindings(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  const distinct = await prepare(bench, step, {
    tenant: other.tenant,
    user: other.user,
    email: 'namesake@example.invalid',
  });
  const oldNonce = randomUUID();
  const otherStep = step === 'approve' ? 'export' : 'approve';
  await withCommand(bench, step, request, async ({ challenge, finished, pid }) => {
    const nonce = await challenge;
    await record(bench.approver, request.number, step, oldNonce, 0);
    await record(bench.approver, request.number, otherStep, nonce, 0);
    await record(bench.approver, distinct.number, step, nonce, 0);
    await record(bench.approver, request.number, step, nonce, 0, 2);
    await privacyCall(bench.approver, 'record', {
      request: request.number,
      generation: '1',
      found: '0',
    });
    const result = await Promise.race([finished, delay(150, 'still waiting' as const)]);
    assert.equal(result, 'still waiting');
    await bench.admin`select pg_cancel_backend(${pid})`;
    assert.equal((await finished).ok, false);
  });
}

export async function scopeSupersedesTheChallenge(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  await withCommand(bench, step, request, async ({ challenge, finished, pid }) => {
    const nonce = await challenge;
    await review(bench.operator, request.number);
    assert.notEqual(
      await record(bench.approver, request.number, step, nonce, 0),
      'ROLE_CHECK_CLEAR'
    );
    assert.equal(await record(bench.approver, request.number, step, nonce, null), 'STAFF_ACCOUNT');
    await bench.admin`select pg_cancel_backend(${pid})`;
    assert.equal((await finished).ok, false);
  });
  const [row] =
    await bench.admin`select scope_run, roles_found, roles_checked_run, roles_checked_binding
    from public.privacy_requests where id = ${request.number}`;
  assert.deepEqual(row, {
    scope_run: 2,
    roles_found: null,
    roles_checked_run: null,
    roles_checked_binding: null,
  });
  await assertNoReceipt(bench.admin, request.number);
}

export async function lostConnectionInvalidatesChallenge(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  let disconnectedNonce = '';
  await withCommand(bench, step, request, async ({ pid, challenge, finished }) => {
    disconnectedNonce = await challenge;
    await bench.admin`select pg_terminate_backend(${pid})`;
    assert.equal((await finished).ok, false);
  });
  await withCommand(bench, step, request, async ({ challenge, finished, pid }) => {
    assert.ok((await challenge) !== disconnectedNonce, 'Each command needs a fresh challenge');
    await record(bench.approver, request.number, step, disconnectedNonce, 0);
    assert.equal(await Promise.race([finished, delay(150, 'waiting')]), 'waiting');
    await bench.admin`select pg_cancel_backend(${pid})`;
    assert.equal((await finished).ok, false);
  });
  await assertNoReceipt(bench.admin, request.number);
}

export async function timeoutReleasesAccount(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  await withCommand(
    bench,
    step,
    request,
    async ({ challenge, finished }) => {
      await challenge;
      assert.equal((await finished).ok, false);
    },
    '3s'
  );
  await bench.second.begin(async tx => {
    const rows = await tx`select id from public."user" where tenant_id = ${request.tenant}
      and id = ${request.user} for update nowait`;
    assert.equal(rows.length, 1);
  });
  await assertNoReceipt(bench.admin, request.number);
}

export async function rejectsUnsafeLogging(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  const client = step === 'approve' ? bench.approver : bench.operator;
  const [{ login }] = await client<{ login: string }[]>`select session_user::text as login`;
  const role = bench.admin(login);
  await bench.admin`alter role ${role} set log_statement = 'all'`;
  try {
    await assert.rejects(privacyCall(client, step, { request: request.number }), {
      message: 'LOGGING',
      code: 'P1305',
    });
  } finally {
    await bench.admin`alter role ${role} set log_statement = 'none'`;
  }
  await assertNoReceipt(bench.admin, request.number);
}
