import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`);
  },
}));

import StaffDashboardPage from './page';

// 1a n06: the staff home has no screen of its own; it must land on the work queue.
describe('StaffDashboardPage', () => {
  it.each(['sq', 'en'])('sends /%s/staff to the localized claims queue', async locale => {
    await expect(StaffDashboardPage({ params: Promise.resolve({ locale }) })).rejects.toThrow(
      `redirect:/${locale}/staff/claims`
    );
  });
});
