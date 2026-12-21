import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { readReleaseJournal, sha256 } from '../../src/release-migrations';
import { runSequentially } from '../in-order';
import { attempts, candidate, type Fixture } from './release-foreign-owner.fixture';
import { assertLedger, assertRefusal } from './release-migration-fixture';
import { folder, policy } from './release-migration-journal.fixture';

// 0113 is the only registered contract. A valid K1 inspection must get as far as
// rejecting its stale prefix. A wrong binding must stop both modes before that.
export async function proveArmedInspection(
  fixture: Fixture,
  original: string,
  armed: string,
  configure: (pin: string) => void
) {
  const manifest = JSON.parse(readFileSync(original, 'utf8'));
  await runSequentially([sha256('wrong'), armed], async pin => {
    configure(pin);
    const bytes = JSON.stringify({ ...manifest, k1BindingSha256: pin });
    writeFileSync(fixture.files('manifest.json'), bytes);
    const receipt = { ...fixture.receipt(), manifestSha256: sha256(bytes) };
    const contract = await fixture.run('contract', fixture.approval(receipt));
    assertRefusal(contract, pin === armed ? 'EXPAND_PREFIX_MISMATCH' : 'K1_BINDING_MISMATCH');
    const before = await fixture.withOwner(attempts);
    assert.ok(before.some(row => row.nonce === receipt.attempt));
    const recovery = await fixture.run('recover');
    assertRefusal(recovery, pin === armed ? 'RECOVERY_LEDGER_MISMATCH' : 'K1_BINDING_MISMATCH');
    assert.deepEqual(await fixture.withOwner(attempts), before);
    await fixture.withOwner(owner =>
      assertLedger(owner, fixture.journal, fixture.journal.entries.length)
    );
  });
}

export async function proveCompatibleRevert(t: TestContext, fixture: Fixture, armed: string) {
  // A separately exported journal has distinct bytes, but must describe the same
  // applied SQL and ordering. Neither candidate can apply another migration here.
  const alternate = candidate(t, fixture.journal.entries.length - 1);
  const path = join(alternate.dir, 'meta/_journal.json');
  writeFileSync(path, JSON.stringify(JSON.parse(readFileSync(path, 'utf8')), null, 2));
  const next = readReleaseJournal(alternate.dir, policy, {
    candidateRoot: alternate.dir,
    policyRoot: folder,
  });
  assert.notEqual(next.journalSha256, fixture.config.journalSha256);
  assert.equal(next.ledgerSha256, fixture.config.ledgerSha256);
  const original = readFileSync(fixture.files('config.json'), 'utf8');
  const current = JSON.parse(original);
  const releases = [
    { dir: alternate.dir, commitSha: 'b'.repeat(40), journalSha256: next.journalSha256 },
    {
      dir: undefined,
      commitSha: fixture.config.commitSha,
      journalSha256: fixture.config.journalSha256,
    },
  ];
  assertRefusal(await fixture.run('expand', {}, alternate.dir), 'CANDIDATE_PIN_MISMATCH');
  await runSequentially(releases, async ({ dir, commitSha, journalSha256 }) => {
    writeFileSync(
      fixture.files('config.json'),
      JSON.stringify({ ...current, commitSha, journalSha256 })
    );
    const result = await fixture.run('expand', {}, dir);
    assert.equal(result.code, 0, result.stderr);
    const manifest = JSON.parse(result.stdout);
    assert.equal(manifest.commitSha, commitSha);
    assert.equal(manifest.k1BindingSha256, armed);
    assert.equal(manifest.plan.journalSha256, journalSha256);
    assert.equal(manifest.plan.beforeCount, fixture.journal.entries.length);
    assert.equal(manifest.plan.finalCount, fixture.journal.entries.length);
    await fixture.withOwner(async owner => {
      await assertLedger(owner, fixture.journal, fixture.journal.entries.length);
      const [receipt] = await owner`SELECT request_digest FROM public.pilot_role_receipts`;
      assert.equal(receipt.request_digest, sha256('retained'));
      await assert.rejects(owner`DELETE FROM public.pilot_role_binding`, { code: 'PK101' });
    });
  });
}
