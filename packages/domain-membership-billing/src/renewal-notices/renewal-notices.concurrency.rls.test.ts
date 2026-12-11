import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  jobDeps,
  notices,
  openSwitch,
  seedMember,
  stubProvider,
  tenantA,
  until,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'two overlapping runs hold distinct notices in flight, and a stale skip cannot overwrite a send',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    for (const member of ['race-1', 'race-2', 'race-3']) {
      await seedMember(admin, tenantA, member, new Date(real + 10 * DAY));
    }
    await openSwitch(admin, tenantA);
    const { runMembershipRenewalNotices, queueMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const deps = jobDeps(undefined, 30_000);
    const authority = paymentPortTestScheduledAuthority(tenantA);
    await queueMembershipRenewalNotices(authority, new Date());

    // Force the overlap: both runs reach the provider while both sends are still in flight.
    provider.hold();
    const first = runMembershipRenewalNotices(authority, deps);
    const second = runMembershipRenewalNotices(authority, deps);
    await until(() => provider.started().length >= 2);
    const inFlight = provider.started().slice(0, 2);
    expect(new Set(inFlight).size).toBe(2);
    const claimed = (await notices(admin)).filter(row => row.state === 'claimed');
    expect(claimed).toHaveLength(2);
    expect(new Set(claimed.map(row => row.lease_token)).size).toBe(2);
    provider.release();
    const [one, two] = await Promise.all([first, second]);
    expect([...one.failures, ...two.failures]).toEqual([]);
    expect(one.sent).toBeGreaterThanOrEqual(1);
    expect(two.sent).toBeGreaterThanOrEqual(1);
    expect(provider.sentTo().sort((a, b) => a.localeCompare(b))).toEqual([
      'race-1@example.test',
      'race-2@example.test',
      'race-3@example.test',
    ]);
    expect((await notices(admin)).every(row => row.state === 'sent')).toBe(true);
  }),
  120_000
);
