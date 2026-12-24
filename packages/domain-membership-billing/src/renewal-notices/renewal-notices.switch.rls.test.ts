import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import { lastCoveredDay } from '../port/calendar';
import {
  DAY,
  jobDeps,
  notices,
  openSwitch,
  seedMember,
  stubProvider,
  tenantA,
  tenantB,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'queues nothing while the tenant switch is closed, then delivers each period exactly once',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'due-member', new Date(real + 10 * DAY));
    await seedMember(admin, tenantA, 'far-member', new Date(real + 90 * DAY));
    await seedMember(admin, tenantA, 'cancelled-member', new Date(real + 10 * DAY), {
      cancelAtPeriodEnd: true,
    });
    await seedMember(admin, tenantB, 'other-tenant-member', new Date(real + 10 * DAY));

    const { runMembershipRenewalNotices, queueMembershipRenewalNotices } = await import('./index');
    const provider = stubProvider();
    const deps = jobDeps();
    const authorityA = paymentPortTestScheduledAuthority(tenantA);

    // Switch closed: nothing is queued or sent, for either entry point.
    expect(await queueMembershipRenewalNotices(authorityA, new Date(real))).toEqual({
      disabled: true,
      queued: 0,
    });
    expect(await runMembershipRenewalNotices(authorityA, deps)).toMatchObject({
      disabled: true,
      queued: 0,
      sent: 0,
    });
    expect(await notices(admin)).toEqual([]);
    expect(provider).not.toHaveBeenCalled();

    // Open for tenant A only. One notice for the one eligible member, none for the others.
    await openSwitch(admin, tenantA);
    expect(await runMembershipRenewalNotices(authorityA, deps)).toMatchObject({
      disabled: false,
      queued: 1,
      sent: 1,
      failed: 0,
    });
    const [row] = await notices(admin);
    expect(row).toMatchObject({ member_user_id: 'due-member', state: 'sent', attempts: 1 });
    expect(provider).toHaveBeenCalledOnce();
    expect(provider.mock.calls[0][1].headers).toMatchObject({ 'Idempotency-Key': row.id });
    const body = JSON.parse(String(provider.mock.calls[0][1].body));
    expect(body.to).toEqual(['due-member@example.test']);
    // The mail names the last covered day, the one every screen shows.
    const lastDay = lastCoveredDay(new Date(real + 10 * DAY));
    expect(body.subject).toContain(`Anëtarësia juaj Interdomestik mbaron më ${lastDay}`);
    expect(body.html).toContain(lastDay);

    // Case 3: a second run after a finished run sends nothing; a second enqueue adds nothing.
    expect(await runMembershipRenewalNotices(authorityA, deps)).toMatchObject({
      queued: 0,
      sent: 0,
      failed: 0,
    });
    expect(await queueMembershipRenewalNotices(authorityA, new Date(real))).toEqual({
      disabled: false,
      queued: 0,
    });
    expect(await notices(admin)).toHaveLength(1);
    expect(provider).toHaveBeenCalledOnce();

    // Tenant B has no switch: its run queues nothing, and A's rows stay invisible to it.
    const authorityB = paymentPortTestScheduledAuthority(tenantB);
    expect(await runMembershipRenewalNotices(authorityB, deps)).toMatchObject({
      disabled: true,
    });
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { sql } = await import('@interdomestik/database');
    expect(
      await withTenantAuthority(authorityB, tx =>
        tx.execute(sql`select id from membership_renewal_notices`)
      )
    ).toHaveLength(0);
  }),
  120_000
);
