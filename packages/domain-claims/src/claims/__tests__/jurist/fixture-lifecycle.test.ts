import { setTimeout } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { withJuristFixture } from './fixture';

const observed = vi.hoisted(() => ({ events: [] as string[] }));

vi.mock('../../../../../database/test/pg/scratch-database', () => ({
  async withScratchDatabase() {
    observed.events.push('opened');
    try {
      await setTimeout(120);
    } finally {
      observed.events.push('disposed');
    }
  },
}));

it.fails(
  'D1 reports a case timeout while its fixture still owns resources',
  { timeout: 15 },
  async () => {
    await withJuristFixture(async () => {});
  }
);

it('D1 joins the timed-out fixture disposal before the following case', () => {
  expect(observed.events).toEqual(['opened', 'disposed']);
});
