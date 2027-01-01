import { expect, it, vi } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
  runtimeRole,
  scratchServerMissing,
  withPaymentPortDatabase,
  withPaymentPortTestTransaction,
  type PaymentPortDatabase,
} from '../../../database/test/exchange-rates.fixture';
import { provision } from '../../../database/test/runtime-grants-fixture';
import { seedSponsorScope } from '../../../database/test/sponsor-test-fixture';

const end = '2040-07-31T22:00:00.000Z'; // August 1 at 00:00 in Skopje.
const beforeEnd = new Date('2040-07-31T21:59:59.999Z');

async function activateDirect(admin: PaymentPortDatabase['admin'], subscriptionId: string) {
  await admin`update subscriptions set status = 'active', provider = null,
    current_period_start = '2040-01-01T00:00:00Z', current_period_end = ${end}
    where id = ${subscriptionId}`;
}

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'one member counts once across coverage models and a foreign membership gives no access',
  { timeout: 60_000 },
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withPaymentPortDatabase(
      async ({ admin }) => {
        await provision(admin, runtimeRole);
        const home = await seedSponsorScope(admin);
        const other = await seedSponsorScope(admin);
        await activateDirect(admin, home.subscription);
        await activateDirect(admin, other.subscription);
        const { hasActiveMembership } = await import('../subscription');
        const { getTenantMembershipLifecycleCounts } =
          await import('../subscription/lifecycle-reporting');
        const { sql } = await import('drizzle-orm');
        const homeMember = () => paymentPortTestSession(home.tenant, home.user, 'member');
        const otherMember = () => paymentPortTestSession(other.tenant, other.user, 'member');
        const counts = () =>
          getTenantMembershipLifecycleCounts({
            authority: paymentPortTestScheduledAuthority(home.tenant),
          });

        await withPaymentPortTestTransaction(
          homeMember(),
          async tx => {
            const [posture] = await tx.execute(sql`select rolsuper, rolbypassrls
              from pg_roles where rolname = current_user`);
            expect(posture).toEqual({ rolsuper: false, rolbypassrls: false });
          },
          'read committed'
        );
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
          vi.setSystemTime(beforeEnd);
          await expect(hasActiveMembership(home.user, homeMember())).resolves.toBe(true);
          await expect(hasActiveMembership(other.user, otherMember())).resolves.toBe(true);
          await expect(hasActiveMembership(other.user, homeMember())).resolves.toBe(false);
          await expect(counts()).resolves.toMatchObject({ total: 1, accessActive: 1 });

          // Add overlapping roster data for the same person. The count also holds if that
          // roster is ineligible: the existing direct subscription still gives one entitlement.
          await admin`update sponsor_roster_entries
            set conflict_decision = 'accepted', conflict_decided_at = now(), starts_at = '2040-01-01T00:00:00Z'
            where id = ${home.sponsor_roster_entries}`;
          await expect(counts()).resolves.toMatchObject({ total: 1, accessActive: 1 });

          vi.setSystemTime(new Date(end));
          await expect(hasActiveMembership(other.user, otherMember())).resolves.toBe(false);

          // Cancel before the contractual end while leaving that date intact.
          vi.setSystemTime(new Date('2040-06-30T21:59:59.999Z'));
          await expect(hasActiveMembership(other.user, otherMember())).resolves.toBe(true);
          await admin`update subscriptions set status = 'canceled' where id = ${other.subscription}`;
          vi.setSystemTime(new Date('2040-06-30T22:00:00.000Z'));
          await expect(hasActiveMembership(other.user, otherMember())).resolves.toBe(false);
        } finally {
          vi.useRealTimers();
        }
      },
      undefined,
      1
    );
  }
);
