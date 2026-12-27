import { walkScreen } from '@/components/membership/member-import-screen-walk.test-support';
import { expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('../use-staff-import', () => ({ useStaffImport: () => [held.state, () => undefined] }));
vi.mock('next-intl', importActual => importActual());

import { staffLane } from '../staff-import-walk.test-support';
import { StaffMemberImport } from './StaffMemberImport';

// 200 walks of four events each from the states that the reducer reaches.
it('shows and keeps in the staff screen only what the present epoch brought', () => {
  const { faults, cards, kept } = walkScreen(staffLane, state => {
    held.state = state;
    return <StaffMemberImport />;
  });
  expect(faults).toEqual([]);
  // The walks met the cards that remember something, and set it there.
  for (const card of ['choose', 'eligible', 'result-unknown', 'result-stillUnknown', 'loading']) {
    expect(cards).toContain(`staff-import-${card}`);
  }
  expect(kept).toBeGreaterThan(100);
}, 60_000);
