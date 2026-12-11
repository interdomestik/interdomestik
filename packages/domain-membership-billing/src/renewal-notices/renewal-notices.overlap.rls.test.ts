import { expect, it, vi } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import { clearClaimGate, gateFirstClaim, gatedWorkerModule } from './__tests__/claim-gate';
import {
  DAY,
  jobDeps,
  notices,
  openSwitch,
  restoreStubsAfterEach,
  rlsRun,
  seedMember,
  stubProvider,
  tenantA,
  until,
} from './__tests__/renewal-notices.test-support';

vi.mock('../expiry-deliveries', async importOriginal =>
  (await import('./__tests__/claim-gate')).gatedWorkerModule(await importOriginal())
);

restoreStubsAfterEach(clearClaimGate);

it(
  'a second run that reaches a notice while the first is still sending counts it neither held nor failed',
  rlsRun(async ({ admin }) => {
    await seedMember(admin, tenantA, 'inflight', new Date(Date.now() + 10 * DAY));
    await openSwitch(admin, tenantA);
    const gate = gateFirstClaim();
    const { runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const deps = jobDeps(undefined, 30_000);
    const authority = paymentPortTestScheduledAuthority(tenantA);

    // B holds a due list that still contains the notice; A then authorizes it and keeps sending.
    const second = runMembershipRenewalNotices(authority, deps);
    await new Promise(resolve => setTimeout(resolve, 500));
    provider.hold();
    const first = runMembershipRenewalNotices(authority, deps);
    await until(() => provider.started().length === 1);
    gate.release();
    expect(await second).toMatchObject({ sent: 0, held: 0, failed: 0, failures: [] });

    // The authorization has no stored outcome while A is still sending.
    const [row] = await notices(admin);
    expect(row).toMatchObject({ state: 'claimed', last_error_code: null });
    provider.release();
    expect(await first).toMatchObject({ sent: 1, held: 0, failed: 0, failures: [] });
    expect(provider).toHaveBeenCalledOnce();
  }),
  120_000
);
