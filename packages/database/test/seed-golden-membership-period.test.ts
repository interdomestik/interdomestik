import assert from 'node:assert/strict';
import test from 'node:test';
import { activePeriodEnd } from '../src/seed-golden/memberships';
import { createSeedConfig } from '../src/seed-types';

const e2e = createSeedConfig('e2e', new Date('2026-01-01T00:00:00Z'));

test('an active golden membership ends one year after the base time of the seed', () => {
  const end = activePeriodEnd(e2e.at, new Date('2026-12-31T23:59:59.999Z'));
  assert.equal(end.toISOString(), '2027-01-01T00:00:00.000Z');
});

test('the fixed e2e base time never seeds an active membership that is already over', () => {
  for (const now of [
    '2027-01-01T00:00:00.000Z',
    '2027-06-30T12:00:00.000Z',
    '2031-01-01T00:00:00Z',
  ])
    assert.ok(activePeriodEnd(e2e.at, new Date(now)) > new Date(now), now);
});
