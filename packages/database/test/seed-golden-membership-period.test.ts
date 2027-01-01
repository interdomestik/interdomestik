import assert from 'node:assert/strict';
import test from 'node:test';
import { activePeriodEnd } from '../src/seed-golden/memberships';
import { createSeedConfig } from '../src/seed-types';

const base = new Date('2026-01-02T00:00:00.000Z');

test('the fixed e2e base time never seeds an active membership that is already over', () => {
  const end = activePeriodEnd(createSeedConfig('e2e', base));
  assert.equal(end.toISOString(), '2099-12-31T00:00:00.000Z');
});

test('every other golden seed ends the membership one year after its base time', () => {
  const golden = createSeedConfig('golden', base);
  for (const context of [golden, { at: golden.at }])
    assert.equal(activePeriodEnd(context).toISOString(), '2027-01-02T00:00:00.000Z');
});
