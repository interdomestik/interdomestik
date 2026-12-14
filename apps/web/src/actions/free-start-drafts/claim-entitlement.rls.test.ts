// @vitest-environment node

import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import {
  runtimeRole,
  withPaymentPortDatabase,
} from '../../../../../packages/database/test/exchange-rates.fixture';

const admit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  requireAdmittedMember: admit,
}));

const home = 'wp07-expiry-home';
const foreign = 'wp07-expiry-foreign';
const member = 'wp07-expiry-member';
const sameTenantMember = 'wp07-expiry-same-tenant';
const otherMember = 'wp07-expiry-other-member';
const draftOwner = {
  accessTenantId: home,
  actorRole: 'member',
  ownerUserId: member,
  tenantId: home,
} as const;
const end = new Date('2040-07-01T12:00:00.000Z');
const graceEnd = new Date('2040-07-05T12:00:00.000Z');

it(
  'ends direct access on the stored date without a provider event under the restricted role',
  { skip: process.env.S8_STAFF_DETAIL_DB_PROOF !== '1', timeout: 60_000 },
  async () => {
    await withPaymentPortDatabase(
      async ({ admin }) => {
        // Match the application's read grants in the disposable journal fixture.
        await admin.unsafe(`grant usage on schema public to "${runtimeRole}"`);
        await admin.unsafe(`grant select on "user", subscriptions, sponsor_terms,
        sponsor_term_revisions, sponsor_revision_decisions, sponsor_roster_entries,
        sponsor_handover_intents to "${runtimeRole}"`);
        await admin`insert into tenants (id, name, legal_name, country_code) values
        (${home}, 'Synthetic home', 'Synthetic home', 'MK'),
        (${foreign}, 'Synthetic foreign', 'Synthetic foreign', 'XK')`;
        const memberEmail = `${member}@example.test`;
        const sameTenantEmail = `${sameTenantMember}@example.test`;
        const otherMemberEmail = `${otherMember}@example.test`;
        await admin`insert into "user" (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt") values
        (${member}, ${home}, 'Synthetic member', ${memberEmail}, true, 'member', now(), now()),
        (${sameTenantMember}, ${home}, 'Synthetic member', ${sameTenantEmail}, true, 'member', now(), now()),
        (${otherMember}, ${foreign}, 'Synthetic member', ${otherMemberEmail}, true, 'member', now(), now())`;
        await admin`insert into subscriptions (id, tenant_id, user_id, status, plan_id, provider, current_period_end) values
        (${member}, ${home}, ${member}, 'active', 'synthetic-wp07', null, ${end.toISOString()}),
        (${sameTenantMember}, ${home}, ${sameTenantMember}, 'active', 'synthetic-wp07', null, ${graceEnd.toISOString()}),
        (${otherMember}, ${foreign}, ${otherMember}, 'active', 'synthetic-wp07', null, ${graceEnd.toISOString()})`;

        const { withTenantAuthority } =
          await import('@interdomestik/database/tenant-authority-context');
        const { mintTestTenantAuthority } =
          await import('@interdomestik/database/testing/tenant-authority');
        const { getActiveSubscription, hasActiveMembership } =
          await import('@interdomestik/domain-membership-billing/subscription');
        const { hasAdmittedClaimEntitlement } = await import('./claim-entitlement.core');

        vi.useFakeTimers({ toFake: ['Date'] });
        try {
          const beforeEnd = new Date(end.getTime() - 1);
          vi.setSystemTime(beforeEnd);
          const principal = { userId: member, role: 'member' };
          const authority = mintTestTenantAuthority(home, principal);
          const [posture] = await withTenantAuthority(authority, tx =>
            tx.execute(sql`select current_user as role, rolsuper, rolbypassrls
            from pg_roles where rolname = current_user`)
          );
          expect(posture).toEqual({ role: runtimeRole, rolsuper: false, rolbypassrls: false });
          await expect(hasActiveMembership(member, authority)).resolves.toBe(true);
          await expect(getActiveSubscription(member, authority)).resolves.toMatchObject({
            id: member,
          });
          await expect(hasActiveMembership(otherMember, authority)).resolves.toBe(false);
          await expect(getActiveSubscription(otherMember, authority)).resolves.toBeNull();

          const wrongActor = mintTestTenantAuthority(home, {
            userId: sameTenantMember,
            role: 'member',
          });
          await expect(hasActiveMembership(sameTenantMember, wrongActor)).resolves.toBe(true);
          admit.mockResolvedValueOnce({ ok: true, authorized: { authority: wrongActor } });
          await expect(hasAdmittedClaimEntitlement(draftOwner)).resolves.toBe(false);
          admit.mockResolvedValueOnce({ ok: true, authorized: { authority } });
          await expect(hasAdmittedClaimEntitlement(draftOwner)).resolves.toBe(true);

          for (const now of [end, new Date(end.getTime() + 1)]) {
            vi.setSystemTime(now);
            const authorized = mintTestTenantAuthority(home, principal);
            await expect(hasActiveMembership(member, authorized)).resolves.toBe(false);
            await expect(getActiveSubscription(member, authorized)).resolves.toBeNull();
            admit.mockResolvedValueOnce({ ok: true, authorized: { authority: authorized } });
            await expect(hasAdmittedClaimEntitlement(draftOwner)).resolves.toBe(false);
          }
          const [persisted] =
            await admin`select status, provider, provider_event_id, provider_event_occurred_at
          from subscriptions where id = ${member}`;
          expect(persisted).toEqual({
            status: 'active',
            provider: null,
            provider_event_id: null,
            provider_event_occurred_at: null,
          });

          await admin`update subscriptions set status = 'past_due', grace_period_ends_at = ${graceEnd.toISOString()}
          where id = ${member}`;
          const inGrace = mintTestTenantAuthority(home, principal);
          await expect(hasActiveMembership(member, inGrace)).resolves.toBe(true);
          vi.setSystemTime(graceEnd);
          const afterGrace = mintTestTenantAuthority(home, principal);
          await expect(hasActiveMembership(member, afterGrace)).resolves.toBe(false);
          await expect(getActiveSubscription(member, afterGrace)).resolves.toBeNull();
        } finally {
          vi.useRealTimers();
        }
      },
      undefined,
      1
    );
  }
);
