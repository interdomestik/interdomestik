import test from 'node:test';
import { acknowledgeResetCommit } from '../../src/staging-pg17-reset/session';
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
