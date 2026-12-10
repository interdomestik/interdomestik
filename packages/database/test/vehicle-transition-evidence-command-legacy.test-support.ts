import assert from 'node:assert/strict';
import type { CommandCase } from './vehicle-transition-evidence-command.fixture';
import {
  advanced,
  kinds,
  openHarness,
  recordPair,
  refused,
  rejected,
} from './vehicle-transition-evidence-command-harness.test-support';
import { runSequentially } from './in-order';

export type LegacyCases = { documentless: CommandCase; mismatched: CommandCase };

// Rows written before 0122 (no digest recorded; one without any document) sit in a populated
// database that has just been upgraded. They look like a reviewed valuation and a signed consent,
// and must still never admit vehicle negotiation: they are shown as unverifiable, revocable by staff,
// and only a new attested review (with a recorded version) counts.
export async function proveLegacyRows() {
  const cases = JSON.parse(process.env.OFFICE_VEHICLE_COMMAND_PROOF!) as LegacyCases;
  const receipt: Record<string, { revoked: string[]; fresh: string[] }> = {};
  await runSequentially(
    [
      ['documentless', cases.documentless, null],
      ['mismatched', cases.mismatched, cases.mismatched.documentId],
    ] as const,
    async ([name, fixture, shownDocument]) => {
      const harness = await openHarness(fixture);
      assert.deepEqual(await harness.advance(), rejected, `${name}: legacy proof admits nothing`);
      const rows = await harness.read();
      const byName = (a: string, b: string) => a.localeCompare(b);
      assert.deepEqual(rows.map(row => row.kind).sort(byName), [...kinds].sort(byName));
      assert.ok(
        rows.every(row => row.stale && row.documentId === shownDocument),
        `${name}: unverifiable rows are listed so staff can revoke them`
      );
      await runSequentially(kinds, async kind => {
        assert.deepEqual(
          await harness.record(kind),
          refused,
          `${name}/${kind}: an unverifiable proof stays until it is invalidated`
        );
      });
      assert.deepEqual(await harness.advance(), rejected);
      await runSequentially(rows, async row => {
        const outcome = await harness.invalidate(row.id);
        assert.ok(outcome.success, `${name}: ${JSON.stringify(outcome)}`);
      });
      assert.deepEqual(await harness.read(), []);
      assert.deepEqual(await harness.advance(), rejected, `${name}: invalidation never admits`);
      const fresh = await recordPair(harness);
      assert.deepEqual(
        (await harness.read()).map(row => row.stale),
        [false, false]
      );
      assert.deepEqual(await harness.advance(), advanced);
      receipt[name] = { revoked: rows.map(row => row.id), fresh };
    }
  );
  return { phase: 'legacy', receipt };
}
