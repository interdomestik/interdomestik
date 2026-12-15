import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableCleanup } from '../../src/disposable-client';
import {
  acknowledgeResetCommit,
  withResetCommitOutcome,
} from '../../src/staging-pg17-reset/session';
import { refusal } from './staging-fresh-release.fixture';

test('commit receipt must affirm COMMIT, including when the response is lost', async () => {
  await acknowledgeResetCommit(async () => ({ command: 'COMMIT' }));
  await refusal(
    () => acknowledgeResetCommit(async () => ({ command: 'ROLLBACK' })),
    'A1_RESET_COMMIT_UNCERTAIN'
  );
  await refusal(
    () =>
      acknowledgeResetCommit(async () => {
        throw new Error('synthetic-private-canary-never-returned');
      }),
    'A1_RESET_COMMIT_UNCERTAIN'
  );
});

test('preserves commit uncertainty when closing the client also fails', async () => {
  for (const loseReceipt of [true, false]) {
    const sendCommit = () => {
      if (loseReceipt) return Promise.reject(new Error('synthetic lost receipt'));
      return Promise.resolve({ command: 'COMMIT' });
    };
    let closeAttempts = 0;
    const closeClient = () => {
      closeAttempts += 1;
      return Promise.reject(new Error('synthetic close failure'));
    };

    await refusal(
      () =>
        withResetCommitOutcome(commit =>
          withDisposableCleanup(() => commit(sendCommit), closeClient, 'synthetic cleanup')
        ),
      'A1_RESET_COMMIT_UNCERTAIN'
    );
    assert.equal(closeAttempts, 1);
  }
});
