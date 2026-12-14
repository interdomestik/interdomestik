import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { facts, withRepository } from './free-start-drafts-repository.support';
import { overlap } from './pool-proof.fixture';

test('C19/C20/C23/C32 free-start repository proof', async t => {
  overlap('free-start-drafts-repository', 2);
  await withRepository(t, 107, async ({ context, repository: repo, userIds }) => {
    // prettier-ignore
    const create = (owner: string, summary: string = facts.summary, clientRequestId = randomUUID()) => repo.createFreeStartDraft(context(owner), { ...facts, clientRequestId, summary });
    await t.test('C19 create retries are idempotent', async () => {
      const request = randomUUID();
      const results = await Promise.all([
        create(userIds[0]!, facts.summary, request),
        create(userIds[0]!, facts.summary, request),
      ]);
      assert.equal(
        results.every(result => result.ok),
        true
      );
      if (!results[0]?.ok || !results[1]?.ok) return;
      assert.equal(results[0].draft.id, results[1].draft.id);
      assert.deepEqual(
        [results[0].idempotent, results[1].idempotent].sort((a, b) => Number(a) - Number(b)),
        [false, true]
      );
    });

    await t.test('C20 locking enforces exactly 200 drafts', async () => {
      const results = await Promise.all(Array.from({ length: 201 }, () => create(userIds[1]!)));
      assert.equal(results.filter(result => result.ok).length, 200);
      assert.equal(
        results.filter(result => !result.ok && result.code === 'limitReached').length,
        1
      );
    });

    await t.test('C23 one expected version has one winner', async () => {
      const created = await create(userIds[4]!);
      if (!created.ok) return assert.fail('create failed');
      let arrivals = 0;
      let release!: () => void;
      const start = new Promise<void>(resolve => (release = resolve));
      // prettier-ignore
      const update = async (summary: string) => { if (++arrivals === 2) release(); await start; return repo.updateFreeStartDraft(context(userIds[4]!), { ...facts, expectedVersion: 1, id: created.draft.id, summary }); };
      const results = await Promise.all([update('First update.'), update('Second update.')]);
      assert.equal(results.filter(result => result.ok).length, 1);
      assert.deepEqual(
        results.find(result => !result.ok),
        { ok: false, code: 'conflict', latestVersion: 2 }
      );
    });

    await t.test('C32 isolates 101 owners behind one latch', async () => {
      const owners = userIds.slice(6);
      let release!: () => void;
      const start = new Promise<void>(resolve => (release = resolve));
      const creates = owners.map(async (owner, index) => {
        await start;
        return create(owner, `isolated owner ${index}`);
      });
      release();
      assert.equal((await Promise.all(creates)).filter(result => result.ok).length, 101);
      const pages = await Promise.all(
        owners.map(owner => repo.listFreeStartDrafts(context(owner)))
      );
      assert.equal(
        pages.every(page => page.items.length === 1),
        true
      );
      assert.equal(new Set(pages.flatMap(page => page.items.map(item => item.id))).size, 101);
    });
  });
});
