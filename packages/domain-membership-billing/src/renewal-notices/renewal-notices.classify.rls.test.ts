import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  jobDeps,
  openSwitch,
  seedMember,
  stubProvider,
  tenantA,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'the job reports a stored outcome after authorization as held, and the same code before authorization as failed',
  rlsRun(async ({ admin }) => {
    const authority = paymentPortTestScheduledAuthority(tenantA);
    const { runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider(() => 429);

    // Before authorization: the finish reserve leaves no transport time, so the worker requeues
    // the claim and returns the same code as a stored outcome would, with nothing held.
    await seedMember(admin, tenantA, 'early', new Date(Date.now() + 10 * DAY));
    await openSwitch(admin, tenantA);
    const before = await runMembershipRenewalNotices(authority, {
      ...jobDeps(),
      finishReserveMs: 11 * 60_000,
    });
    expect(provider).not.toHaveBeenCalled();
    expect(before).toMatchObject({ sent: 0, held: 0, failed: 1 });
    expect(before.failures).toEqual([
      expect.objectContaining({ code: 'transport_deadline_elapsed' }),
    ]);
    const [early] = await admin<{ state: string; authorized: boolean }[]>`
    select state, authorized_at is not null as authorized from membership_renewal_notices
    where member_user_id = 'early'`;
    expect(early).toEqual({ state: 'queued', authorized: false });

    // After authorization: the provider refuses; the worker stores the code on the authorized
    // row, and the job reports the notice as held. (The requeued notice is not yet due.)
    await seedMember(admin, tenantA, 'refused', new Date(Date.now() + 11 * DAY));
    const after = await runMembershipRenewalNotices(authority, jobDeps());
    expect(provider.sentTo()).toEqual(['refused@example.test']);
    expect(after).toMatchObject({ sent: 0, held: 1, failed: 0, failures: [] });
  }),
  120_000
);
