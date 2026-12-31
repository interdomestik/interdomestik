import assert from 'node:assert/strict';
import test from 'node:test';

import { runSequentially } from '../in-order';
import { readPhaseLog, startPhaseLog } from '../pg17/staging-runtime-recovery-log.fixture';
import { assertNoReceipt } from '../privacy-request-approval.proofs';
import { privacyCall, type PrivacyNotice } from '../privacy-request-call.fixture';
import {
  prepare,
  steps,
  withCommand,
  type ChallengeRequest,
  type Step,
} from '../privacy-request-challenge.proofs';
import { reviewDigestOf } from '../privacy-request-digest.proofs';
import {
  digest,
  openText,
  requestOf,
  withPrivacyBench,
  type Bench,
  type Line,
} from '../privacy-request.fixture';
import { subject, tenant } from '../privacy-rights.fixture';
import { scratchServerMissing } from './scratch-database';

async function observeCall(
  bench: Bench,
  request: ChallengeRequest,
  step: Step,
  success: boolean,
  onNotice: (notice: PrivacyNotice) => void
) {
  let nonce: string | undefined;
  await withCommand(
    bench,
    step,
    request,
    async ({ challenge, finished }) => {
      nonce = await challenge;
      const [{ status }] = await privacyCall<{ status: string }>(
        bench.approver,
        'recordChallenge',
        {
          request: request.number,
          generation: '1',
          found: '0',
          step,
          nonce,
        },
        { onNotice }
      );
      assert.equal(status, 'ROLE_CHECK_CLEAR');
      const result = await finished;
      if (success) assert.equal(result.ok, true);
      else assert.deepEqual(result, { ok: false, code: 'P1318', message: 'RESULT_CHANGED' });
    },
    '8s',
    onNotice
  );
  assert.ok(nonce, 'The private challenge was not delivered');
  return nonce;
}

function assertQuiet(
  log: string,
  notices: readonly PrivacyNotice[],
  request: ChallengeRequest,
  nonces: string[]
) {
  const captured = log + JSON.stringify(notices);
  const reviewHash = request.reviewDigest === undefined ? [] : [request.reviewDigest];
  for (const value of [
    request.number,
    request.user,
    request.email,
    digest(`${request.number}:${request.email}`),
    ...reviewHash,
    ...nonces,
  ]) {
    assert.ok(
      !captured.includes(value),
      'A sensitive value appeared in the server log or a client notice'
    );
  }
}

async function quietSuccess(bench: Bench) {
  const entry = requestOf();
  const { number } = entry;
  await bench.operator.unsafe(openText(entry));
  const notices: PrivacyNotice[] = [];
  const onNotice = (notice: PrivacyNotice) => {
    notices.push(notice);
  };
  const phase = await startPhaseLog(bench.admin);
  const lines = await privacyCall<Line>(
    bench.operator,
    'review',
    { request: number },
    { onNotice }
  );
  const request = {
    number,
    user: subject.user,
    email: subject.email,
    tenant,
    reviewDigest: reviewDigestOf(lines),
  };
  const [{ status }] = await privacyCall<{ status: string }>(
    bench.approver,
    'record',
    {
      request: number,
      generation: '1',
      found: '0',
    },
    { onNotice }
  );
  assert.equal(status, 'ROLE_CHECK_CLEAR');
  const nonces: string[] = [];
  await runSequentially(steps, async step => {
    nonces.push(await observeCall(bench, request, step, true, onNotice));
  });
  assertQuiet(await readPhaseLog(bench.admin, phase, nonces[0]), notices, request, nonces);
}

async function quietRefusal(bench: Bench, step: Step) {
  const request = {
    ...(await prepare(bench, step)),
    reviewDigest: digest('wrong review digest for log proof'),
  };
  const notices: PrivacyNotice[] = [];
  const phase = await startPhaseLog(bench.admin);
  const nonce = await observeCall(bench, request, step, false, notice => {
    notices.push(notice);
  });
  const log = await readPhaseLog(bench.admin, phase, nonce);
  assert.ok(
    log.includes('RESULT_CHANGED'),
    'The protected refusal did not appear in the server log'
  );
  assertQuiet(log, notices, request, [nonce]);
}

async function unsafeLoggingStopsBeforeBinding(bench: Bench) {
  const request = await prepare(bench, 'approve');
  const [{ login }] = await bench.approver<{ login: string }[]>`select session_user::text as login`;
  const role = bench.admin(login);
  await bench.admin`alter role ${role} set log_statement = 'all'`;
  await bench.admin`alter role ${role} set log_parameter_max_length = -1`;
  try {
    const phase = await startPhaseLog(bench.admin);
    const proof = digest(`${request.number}:${request.email}`);
    await assert.rejects(
      privacyCall(bench.approver, 'approve', { request: request.number, proof }),
      { code: 'P1305', message: 'LOGGING' }
    );
    const log = await readPhaseLog(bench.admin, phase, request.number);
    assert.match(log, /current_setting\('log_parameter_max_length'\)/u);
    assert.doesNotMatch(log, /set_config\('privacy_input\./u);
    assertQuiet(log, [], request, []);
  } finally {
    await bench.admin`alter role ${role} set log_statement = 'none'`;
    await bench.admin`alter role ${role} set log_parameter_max_length = 0`;
  }
  await assertNoReceipt(bench.admin, request.number);
}

test('the privacy challenge and bound values stay out of the server log', async t => {
  assert.ok(
    !scratchServerMissing('REQUIRE_PRIVACY_SERVER_LOG'),
    'The privacy server-log proof requires a disposable database'
  );
  await withPrivacyBench(t, 'privacy_server_log', async bench => {
    const [{ active }] = await bench.admin<{ active: boolean }[]>`
      select pg_current_logfile() is not null as active`;
    assert.equal(active, true, 'Enable the log collector for the privacy server-log proof');
    await bench.admin`set log_statement = 'all'`;
    try {
      await t.test('success across review, both recorders, approval and export', () =>
        quietSuccess(bench)
      );
      await runSequentially(steps, step =>
        t.test(`${step} refusal`, () => quietRefusal(bench, step))
      );
      await t.test('unsafe logging refuses before any bound value', () =>
        unsafeLoggingStopsBeforeBinding(bench)
      );
    } finally {
      await bench.admin`reset log_statement`;
    }
  });
});
