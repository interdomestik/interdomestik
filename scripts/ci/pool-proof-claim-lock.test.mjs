import assert from 'node:assert/strict';
import test from 'node:test';
import { require as load } from 'tsx/cjs/api';

const { whileClaimWriterHoldsLock } = load(
  '../../packages/database/test/wp11-claim-status-rls.fixture.ts',
  import.meta.url
);

// A second lease on either pool queues behind the very lock the observer must see.
function lockedFixture(stalled = false) {
  const release = Promise.withResolvers();
  const observed = [];
  let holding = false;
  let waiting = false;
  const tx = {
    execute(query) {
      const text = query.queryChunks.map(chunk => chunk.value?.join('')).join('');
      if (text.includes('pg_backend_pid() as pid')) return Promise.resolve([{ pid: 41 }]);
      if (!text.includes('pg_blocking_pids')) return Promise.resolve([]);
      assert.ok(holding && waiting);
      observed.push('holder');
      return stalled ? new Promise(() => {}) : Promise.resolve([{ pid: 42 }]);
    },
  };
  const queued = () => release.promise.then(() => assert.fail('observer queued for a lease'));
  const adminDb = {
    execute: queued,
    async transaction(work) {
      assert.equal(holding, false);
      holding = true;
      try {
        return await work(tx);
      } finally {
        holding = false;
        release.resolve();
      }
    },
  };
  const dbRls = {
    execute: queued,
    async transaction() {
      assert.ok(holding && !waiting);
      waiting = true;
      await release.promise;
      waiting = false;
      return 'committed';
    },
  };
  const run = signal =>
    whileClaimWriterHoldsLock(
      { adminDb, dbRls },
      signal,
      () => Promise.resolve(),
      () => dbRls.transaction(),
      pid => {
        assert.equal(pid, 42);
        assert.ok(holding && waiting);
        return Promise.resolve();
      }
    );
  return { run, observed, idle: () => !holding && !waiting };
}

test(
  'WP11 observes the waiter with both single connections occupied',
  { timeout: 2000 },
  async t => {
    const fixture = lockedFixture();
    assert.equal(await fixture.run(t.signal), 'committed');
    assert.deepEqual(fixture.observed, ['holder']);
    assert.ok(fixture.idle());
  }
);

test(
  'WP11 releases both connections when a lock poll never settles',
  { timeout: 6000 },
  async t => {
    const fixture = lockedFixture(true);
    await assert.rejects(fixture.run(t.signal), /Expected a second connection to wait/u);
    assert.deepEqual(fixture.observed, ['holder']);
    assert.ok(fixture.idle());
  }
);
