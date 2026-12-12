import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { withDisposableClient } from '../../../packages/database/src/disposable-client.ts';
import { provisionE2eRuntimeRole } from '../../e2e-runtime-role.mjs';
import { checkClient } from './observer.mjs';

async function contention(pool) {
  const held = await pool.reserve();
  const [{ pid }] = await held.unsafe('select pg_backend_pid() as pid');
  const pending = pool.reserve();
  let waited;
  try {
    waited = await Promise.race([pending.then(() => false), wait(400, true)]);
  } finally {
    held.release();
  }
  const resumed = await Promise.race([pending, wait(5000, null, { ref: false })]);
  assert.ok(resumed, 'waiting acquisition did not resume');
  try {
    const [row] = await resumed.unsafe('select pg_backend_pid() as pid');
    assert.ok(waited && row.pid === pid, 'capacity violation: second acquisition did not wait');
  } finally {
    resumed.release();
  }
}
const adminUrl = process.env.DATABASE_URL;
const runtime = await provisionE2eRuntimeRole({ adminUrl });
for (const url of [adminUrl, runtime]) {
  for (const max of [1, 4]) {
    await withDisposableClient(url, { max, applicationName: 'pool_contention' }, async pool => {
      if (max === 4) pool.options.max = 1;
      checkClient(pool, 'fixture', 1);
      if (max === 1) await contention(pool);
      else await assert.rejects(contention(pool), /capacity violation/u);
    });
  }
}
console.log(
  'pool-proof: both cap-one drivers waited and resumed, both disguised four-connection drivers refused'
);
