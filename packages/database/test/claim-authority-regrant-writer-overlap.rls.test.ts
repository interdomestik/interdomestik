import assert from 'node:assert/strict';
import test from 'node:test';
import { regrantWriter } from './claim-authority-regrant-writer.fixture';
import { withDomainPools } from './claim-correspondence-domain.fixture';
import { withRegisterDb } from './claim-correspondence.fixture';
import { overlap } from './pool-proof.fixture';

test('two concurrent re-grants leave exactly one active row', async t => {
  await withRegisterDb(
    t,
    ({ admin, runtime }) =>
      withDomainPools(admin, runtime, async () => {
        const { grant, revokeById, seed, rows, audits } = await regrantWriter(admin);
        const { claim, doc } = await seed();
        const first = await grant(claim.id, doc.id);
        assert.ok(first.ok);
        await revokeById(claim.id, first.authorityId);
        const outcomes = await Promise.all([grant(claim.id, doc.id), grant(claim.id, doc.id)]);
        assert.deepEqual(
          outcomes.map(outcome => outcome.ok).sort((a, b) => Number(a) - Number(b)),
          [false, true]
        );
        assert.deepEqual(
          outcomes.find(outcome => !outcome.ok),
          { ok: false, code: 'conflict' }
        );
        const stored = await rows(claim.id);
        assert.equal(stored.filter(row => row.revoked_at === null).length, 1);
        assert.equal(stored.length, 2);
        assert.equal((await audits(claim.id)).length, 2);
      }),
    overlap('claim-authority-regrant-writer', 2),
    true
  );
});
