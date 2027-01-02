import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { guardRollback } from './configure-vercel-gate-url.mjs';

async function withRollbackEnv(aliasMoved, contents, callback) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-rollback-'));
  const before = { ...process.env };
  process.env.STAGING_PREIMAGE_RECEIPT_PATH = path.join(directory, 'preimage.json');
  process.env.STAGING_ROLLBACK_RECEIPT_PATH = path.join(directory, 'rollback.json');
  process.env.STAGING_ALIAS_MOVED_SIGNAL = aliasMoved;
  process.env.GITHUB_RUN_ATTEMPT = '1';
  if (contents !== undefined)
    fs.writeFileSync(process.env.STAGING_PREIMAGE_RECEIPT_PATH, contents, { mode: 0o600 });
  try {
    await callback(process.env.STAGING_ROLLBACK_RECEIPT_PATH);
  } finally {
    process.env = before;
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
test('missing preimage is not-required only when movement is unconfirmed', async () => {
  await withRollbackEnv('false', undefined, async rollbackPath => {
    assert.equal(await guardRollback(), false);
    assert.equal(JSON.parse(fs.readFileSync(rollbackPath, 'utf8')).outcome, 'not-required');
  });
});
test('missing preimage after confirmed movement remains hard red', async () => {
  await withRollbackEnv('true', undefined, async rollbackPath => {
    await assert.rejects(() => guardRollback(), /confirmed alias movement.*preimage/u);
    assert.equal(JSON.parse(fs.readFileSync(rollbackPath, 'utf8')).outcome, 'failed');
  });
});
test('malformed preimage remains hard red regardless of movement signal', async () => {
  await withRollbackEnv('false', '{', async rollbackPath => {
    await assert.rejects(() => guardRollback(), /JSON|position|unexpected/iu);
    assert.equal(JSON.parse(fs.readFileSync(rollbackPath, 'utf8')).outcome, 'failed');
  });
});
