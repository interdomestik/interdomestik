import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { runSequentially } from './in-order';
import { readPhaseLog, startPhaseLog } from './pg17/staging-runtime-recovery-log.fixture';
import { prepare, record, steps, withCommand, type Step } from './privacy-request-challenge.proofs';
import { digest, withPrivacyBench, type Bench } from './privacy-request.fixture';

async function provesQuietServerLog(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  await bench.admin`set log_statement = 'all'`;
  try {
    const phase = await startPhaseLog(bench.admin);
    let challengeNonce: string | undefined;
    await withCommand(bench, step, request, async ({ challenge, finished }) => {
      challengeNonce = await challenge;
      assert.equal(
        await record(bench.approver, request.number, step, challengeNonce, 0),
        'ROLE_CHECK_CLEAR'
      );
      const result = await finished;
      // The invalid digest makes this a safe refusal after both sensitive bound statements.
      assert.equal(result.ok ? undefined : result.message, 'RESULT_CHANGED');
    });
    assert.ok(challengeNonce, 'No server challenge was delivered');
    const log = await readPhaseLog(bench.admin, phase, challengeNonce);
    assert.ok(
      log.includes('RESULT_CHANGED'),
      'The protected command did not appear in the server log'
    );
    for (const value of [
      request.number,
      request.email,
      request.user,
      digest(`${request.number}:${request.email}`),
    ]) {
      assert.ok(!log.includes(value), 'A bound value appeared in the PostgreSQL server log');
    }
  } finally {
    await bench.admin`reset log_statement`;
  }
}

export async function provePrivacyServerLog(t: TestContext) {
  await withPrivacyBench(t, 'privacy_server_log', async bench => {
    const [{ active }] = await bench.admin<{ active: boolean }[]>`
      select pg_current_logfile() is not null as active`;
    if (!active && process.env.REQUIRE_PRIVACY_SERVER_LOG !== '1') {
      t.skip('Requires the disposable PostgreSQL server log collector');
      return;
    }
    assert.equal(active, true, 'Enable the log collector for the privacy server-log proof');
    await runSequentially(steps, step => t.test(step, () => provesQuietServerLog(bench, step)));
  });
}
