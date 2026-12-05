import { setTimeout } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { withCommandFixture } from './__tests__/commands.fixture';

const observed = vi.hoisted(() => ({ disposed: false }));

vi.mock('../../../database/test/wp07-membership-periods.fixture', () => ({
  async withPeriodsFixture() {
    await setTimeout(120);
    observed.disposed = true;
  },
}));

it.fails(
  'reports the case timeout while its fixture still owns resources',
  { timeout: 15 },
  async () => {
    await withCommandFixture(async () => {});
  }
);

it('finishes the timed-out fixture before the next case runs', () => {
  expect(observed.disposed).toBe(true);
});
