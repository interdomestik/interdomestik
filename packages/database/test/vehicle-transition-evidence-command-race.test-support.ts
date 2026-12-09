import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import type { CommandCases, RacePhase } from './vehicle-transition-evidence-command.fixture';
import {
  openHarness,
  recordPair,
} from './vehicle-transition-evidence-command-harness.test-support';

// Child side of the two-connection document-change race. The parent changes the reviewed document
// through the migration owner; the child holds (race-first) or waits for (race-second) the
// transition. Lines on stdin/stdout are the only coordination.
export async function proveRace(phase: RacePhase) {
  const cases = JSON.parse(process.env.OFFICE_VEHICLE_COMMAND_PROOF!) as CommandCases;
  const harness = await openHarness(phase === 'race-first' ? cases.raceFirst : cases.raceSecond);
  const ids = await recordPair(harness);
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  const expect = async (line: string) => {
    const next = await lines.next();
    assert.equal(next.value, line);
  };
  try {
    if (phase === 'race-first') {
      // The status is written under the document and evidence locks, then the commit waits.
      const outcome = await harness.advance(async result => {
        console.log(`RACE_HELD ${JSON.stringify(result)}`);
        await expect('COMMIT');
      });
      return { phase, ids, outcome };
    }
    console.log('RACE_READY');
    await expect('GO');
    return { phase, ids, outcome: await harness.advance() };
  } finally {
    input.close();
  }
}
