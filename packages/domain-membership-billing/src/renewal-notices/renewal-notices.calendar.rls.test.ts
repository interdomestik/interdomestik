import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  openSwitch,
  restoreStubsAfterEach,
  rlsRun,
  seedMember,
  tenantA,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'queues a last covered day of 31 August on 31 July, once, and stores the day people see',
  rlsRun(async ({ admin }) => {
    await seedMember(admin, tenantA, 'cash-year', new Date('2028-08-31T22:00:00.000Z'));
    await seedMember(admin, tenantA, 'older-row', new Date('2028-09-01T10:00:00.000Z'));
    await seedMember(admin, tenantA, 'next-day', new Date('2028-09-01T22:00:00.000Z'));
    await openSwitch(admin, tenantA);
    const { queueMembershipRenewalNotices } = await import('./index');
    const authority = paymentPortTestScheduledAuthority(tenantA);
    const run = (at: string) => queueMembershipRenewalNotices(authority, new Date(at));

    // The last second of 30 July in Skopje, then the first second of 31 July.
    expect(await run('2028-07-30T21:59:59.000Z')).toEqual({ disabled: false, queued: 0 });
    expect(await run('2028-07-30T22:00:00.000Z')).toEqual({ disabled: false, queued: 2 });
    expect(await run('2028-07-31T07:00:00.000Z')).toEqual({ disabled: false, queued: 0 });
    const stored = await admin<{ member_user_id: string; period_end: string }[]>`
      select member_user_id, period_end::text from membership_renewal_notices
      order by member_user_id`;
    expect(stored.map(row => [row.member_user_id, row.period_end])).toEqual([
      ['cash-year', '2028-08-31'],
      ['older-row', '2028-08-31'],
    ]);
  }),
  120_000
);
