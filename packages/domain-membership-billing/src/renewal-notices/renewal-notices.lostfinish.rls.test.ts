import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  jobDeps,
  openSwitch,
  seedMember,
  stageRow,
  stubProvider,
  tenantA,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'a provider acceptance whose finish is lost leaves the notice authorized, out of every later batch, with one handoff',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'accepted', new Date(real + 10 * DAY));
    await openSwitch(admin, tenantA);
    const { runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const authority = paymentPortTestScheduledAuthority(tenantA);

    // The provider accepts, then the worker stalls past its lease: the finish is refused.
    provider.onCall(async () => {
      provider.onCall(null);
      await stageRow(
        admin,
        () =>
          admin`update membership_renewal_notices set lease_until = now() - interval '1 minute'
        where member_user_id = 'accepted'`
      );
    });
    const first = await runMembershipRenewalNotices(authority, jobDeps());
    expect(provider.sentTo()).toEqual(['accepted@example.test']);
    // The worker stored no outcome, so the run reports a failed step, not a held notice.
    expect(first).toMatchObject({ sent: 0, held: 0, failed: 1 });
    expect(first.failures).toEqual([
      expect.objectContaining({ code: 'expiry_operational_failure' }),
    ]);
    const [row] = await admin<{ state: string; authorized: boolean; code: string | null }[]>`
    select state, authorized_at is not null as authorized, last_error_code as code
    from membership_renewal_notices where member_user_id = 'accepted'`;
    expect(row).toEqual({ state: 'claimed', authorized: true, code: null });

    // Every later run excludes it: no second handoff, however often it runs.
    for (let run = 0; run < 2; run += 1) {
      expect(await runMembershipRenewalNotices(authority, jobDeps())).toMatchObject({
        sent: 0,
        held: 0,
        failed: 0,
        queued: 0,
      });
    }
    expect(provider).toHaveBeenCalledOnce();
  }),
  120_000
);
