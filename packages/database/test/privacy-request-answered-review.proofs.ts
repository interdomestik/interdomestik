import assert from 'node:assert/strict';

import { withDisposableClient } from '../src/disposable-client';
import { waitForLockWaiters } from './exchange-rates-lock.fixture';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import {
  finishClearedCommand,
  record,
  withCommand,
  type ChallengeRequest,
  type Command,
  type Step,
} from './privacy-request-challenge.proofs';
import {
  consumptionLock,
  pauseAtConsumption,
  removeConsumptionPause,
} from './privacy-request-consumption.fixture';
import { reviewDigestOf } from './privacy-request-digest.proofs';
import { reviewAcrossChanges } from './privacy-request-review-pause.fixture';
import {
  changed,
  openAndReview,
  requestOf,
  review,
  withoutText,
  type Bench,
  type Line,
} from './privacy-request.fixture';

const beforeRequestLock = 446714;
type Answered = {
  request: ChallengeRequest;
  command: Command;
  holder: number;
  release: () => Promise<void>;
};

async function withAnsweredCommand(
  bench: Bench,
  step: Step,
  lock: number,
  work: (answered: Answered) => Promise<void>
) {
  const { admin, approver, url } = bench;
  const input = requestOf();
  const { lines } = await openAndReview(bench, input);
  const request = { ...input, reviewDigest: reviewDigestOf(lines) };
  if (step === 'export') {
    assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  }
  await withDisposableClient(
    url.toString(),
    { applicationName: 'privacy_answer_gate' },
    async gate => {
      const [{ pid: holder }] = await gate<{ pid: number }[]>`
      select pg_backend_pid() as pid, pg_advisory_lock(${lock}::bigint)`;
      const release = async () => {
        await gate`select pg_advisory_unlock_all()`;
      };
      await withCommand(bench, step, request, async command => {
        try {
          const nonce = await command.challenge;
          assert.equal(await record(approver, request.number, step, nonce, 0), 'ROLE_CHECK_CLEAR');
          await Promise.race([
            waitForLockWaiters(admin, holder, 1),
            command.finished.then(() => assert.fail('Answered command missed the pause')),
          ]);
          await work({ request, command, holder, release });
        } finally {
          await release();
        }
      });
    }
  );
}

function assertNextReview(lines: Line[]) {
  assert.equal(lines.find(({ item }) => item === 'open_point')?.facts?.scopeRun, 2);
}

export function reviewLocksFirst(bench: Bench, step: Step) {
  const anchor =
    'SELECT * INTO checked_request FROM public.privacy_requests WHERE id = p_request FOR UPDATE;';
  return withoutText(
    bench.admin,
    'public.privacy_use_role_check(text,integer,text)',
    anchor,
    `PERFORM pg_advisory_xact_lock(${beforeRequestLock}::bigint);\n  ${anchor}`,
    () =>
      withAnsweredCommand(bench, step, beforeRequestLock, async ({ request, command, release }) => {
        const lines = await reviewAcrossChanges(bench, request.number, {
          table: 'user',
          change: async (_writer, reviewPid) => {
            await release();
            await Promise.race([
              waitForLockWaiters(bench.admin, reviewPid, 1),
              command.finished.then(() => assert.fail('Command did not wait for the review')),
            ]);
          },
        });
        assertNextReview(lines);
        assert.deepEqual(await command.finished, {
          ok: false,
          code: 'P1315',
          message: 'ROLE_CHECK_OPEN',
        });
        await assertNoReceipt(bench.admin, request.number);
      })
  );
}

export function answeredCommandLocksFirst(bench: Bench, step: Step) {
  return changed(bench.admin, pauseAtConsumption, removeConsumptionPause, () =>
    withAnsweredCommand(
      bench,
      step,
      consumptionLock,
      async ({ request, command, holder, release }) => {
        const pending = review(bench.operator, request.number);
        try {
          await Promise.race([
            waitForLockWaiters(bench.admin, holder, 2),
            pending.then(() => assert.fail('Review did not wait for the command')),
          ]);
          await release();
          const result = await command.finished;
          assert.ok(result.ok, result.ok ? undefined : result.message);
          assertNextReview(await pending);
        } finally {
          await release();
          await Promise.allSettled([pending]);
        }
      }
    )
  );
}
