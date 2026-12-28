import { walkScreen } from '@/components/membership/member-import-screen-walk.test-support';
import { expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('../review/use-review', () => ({
  useReview: () => ({
    state: held.state,
    act: () => undefined,
    asking: false,
    notice: false,
    over: false,
  }),
}));
vi.mock('next-intl', importActual => importActual());

import { reviewLane } from '../review/review-walk.test-support';
import { MemberImportReview } from './MemberImportReview';

// 200 walks of four events each from the states that the reducer reaches.
it('shows and keeps in the review screen only what the present epoch brought', () => {
  const { faults, cards, kept } = walkScreen(reviewLane, state => {
    held.state = state;
    return <MemberImportReview expected="unused-by-the-render-walk" />;
  });
  expect(faults).toEqual([]);
  // The walks met the cards with evidence, a decision or an opened warning.
  for (const card of ['detail', 'reconfirm', 'unknown', 'stillUnknown', 'loading']) {
    expect(cards).toContain(`import-review-${card}`);
  }
  expect(kept).toBeGreaterThan(20);
}, 60_000);
