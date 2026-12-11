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
} from './__tests__/renewal-notices.test-support';

vi.mock('../expiry-deliveries', async importOriginal =>
  (await import('./__tests__/claim-gate')).gatedWorkerModule(await importOriginal())
);

restoreStubsAfterEach(clearClaimGate);

it(
  'a second run counts an authorized notice held only once its outcome is stored',
  rlsRun(async ({ admin }) => {
    await seedMember(admin, tenantA, 'stored', new Date(Date.now() + 10 * DAY));
    await openSwitch(admin, tenantA);
    const gate = gateFirstClaim();
    const { runMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider(() => 500);
    const deps = jobDeps(undefined, 30_000);
    const authority = paymentPortTestScheduledAuthority(tenantA);

    const second = runMembershipRenewalNotices(authority, deps);
    await new Promise(resolve => setTimeout(resolve, 500));
    let first;
    try {
      first = await runMembershipRenewalNotices(authority, deps);
    } finally {
      gate.release();
    }
    const [row] = await notices(admin);
    const reached = await second;
    expect(first).toMatchObject({ sent: 0, held: 1, failed: 0, failures: [] });
    expect(row.last_error_code).not.toBeNull();
    expect(reached).toMatchObject({ sent: 0, held: 1, failed: 0, failures: [] });
    expect(provider).toHaveBeenCalledOnce();
  }),
  120_000
);
