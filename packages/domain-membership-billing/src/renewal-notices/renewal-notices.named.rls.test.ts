import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
} from '../../../database/test/exchange-rates.fixture';
import { insert, row, seedSponsorScope } from '../../../database/test/sponsor-seed.test-support';
import { rlsRun, seedMember, type Admin } from './__tests__/renewal-notices.test-support';

const day = '2040-12-31';

async function seedFailedMember(
  admin: Admin,
  tenant: string,
  member: string,
  subscription: string
) {
  const [{ id }] = await admin<{ id: string }[]>`insert into membership_renewal_notices
    (id, tenant_id, member_user_id, subscription_id, period_end)
    values ('replaced-by-trigger', ${tenant}, ${member}, ${subscription}, ${day}) returning id`;
  const lease = randomUUID();
  await admin`update membership_renewal_notices
    set state = 'claimed', attempts = 1, lease_token = ${lease}, lease_until = now() + interval '10 minutes'
    where id = ${id}`;
  await admin`update membership_renewal_notices
    set state = 'failed', lease_token = null, lease_until = null, finish_lease = ${lease},
        last_error_code = 'smtp_pre_acceptance'
    where id = ${id}`;
  return id;
}

async function seedNamedNotices(admin: Admin) {
  const scope = await seedSponsorScope(admin);
  const foreign = await seedSponsorScope(admin);
  const tenant = scope.tenant;
  const member = 'renewal-test-member';
  const omitted = 'renewal-test-omitted';

  for (const id of [member, omitted]) {
    await seedMember(admin, tenant, id, null);
    await admin`update "user" set name = ${id} where id = ${id}`;
  }
  await admin`update "user" set name = 'Synthetic name retained in the account' where id = ${scope.user}`;
  await seedFailedMember(admin, tenant, omitted, `sub-${omitted}`);
  const memberNotice = await seedFailedMember(admin, tenant, member, `sub-${member}`);
  await seedFailedMember(admin, foreign.tenant, foreign.user, foreign.subscription);

  const withoutAccount = {
    ...row(scope, 'sponsor_roster_entries', true),
    id: randomUUID(),
    first_name: 'Synthetic',
    last_name: 'Roster',
  };
  await insert(admin, 'sponsor_roster_entries', withoutAccount);
  for (const [id, rosterEntryId, offset] of [
    ['named-company', scope.sponsor_roster_entries, 2],
    ['company-no-account', withoutAccount.id, 1],
  ] as const) {
    await admin`insert into sponsor_mail_outbox
      (id, tenant_id, roster_entry_id, kind, state, attempts, idempotency_key, terminal_at, created_at)
      values (${id}, ${tenant}, ${rosterEntryId}, 'renewal_notice', 'failed', 4, ${id},
        now() + make_interval(hours => ${offset}), now() + make_interval(hours => ${offset}))`;
  }
  return { scope, foreign, member, memberNotice };
}

async function expectDeniedReaders(
  read: typeof import('./named-list').listNamedRenewalNotices,
  { scope, foreign }: Awaited<ReturnType<typeof seedNamedNotices>>
) {
  for (const role of ['staff', 'branch_manager', 'agent', 'member']) {
    const authority = paymentPortTestSession(scope.tenant, scope.staff, role, scope.branch);
    await expect(read(authority)).rejects.toThrow('own-tenant administrator');
  }
  await expect(read(paymentPortTestScheduledAuthority(scope.tenant))).rejects.toThrow(
    'own-tenant administrator'
  );
  const crossTenant = paymentPortTestSession(
    scope.tenant,
    scope.staff,
    'tenant_admin',
    null,
    foreign.tenant
  );
  await expect(read(crossTenant)).rejects.toThrow('own-tenant administrator');
}

it(
  'names only the rows selected for the own tenant and never recovers a removed roster name',
  rlsRun(async ({ admin }) => {
    const fixture = await seedNamedNotices(admin);
    const { scope, foreign, member, memberNotice } = fixture;
    const { listNamedRenewalNotices, listRenewalNoticesNeedingAttention } = await import('./index');

    const authority = paymentPortTestSession(scope.tenant, scope.staff, 'tenant_admin');
    expect((await listRenewalNoticesNeedingAttention(authority, 3)).map(row => row.id)).toEqual([
      'named-company',
      'company-no-account',
      memberNotice,
    ]);
    const company = {
      kind: 'failed',
      periodEnd: day,
      attempts: 4,
      company: 'Test sponsor',
    };
    const ownRows = [
      { ...company, person: 'Test Person', memberUserId: scope.user },
      { ...company, person: 'Synthetic Roster', memberUserId: null },
      {
        kind: 'failed',
        periodEnd: day,
        attempts: 1,
        person: member,
        company: null,
        memberUserId: member,
      },
    ];
    expect(await listNamedRenewalNotices(authority, 3)).toEqual(ownRows);
    expect(await listNamedRenewalNotices(authority, 1)).toEqual(ownRows.slice(0, 1));
    expect(
      await listNamedRenewalNotices(
        paymentPortTestSession(foreign.tenant, foreign.staff, 'tenant_admin')
      )
    ).toEqual([
      {
        kind: 'failed',
        periodEnd: day,
        attempts: 1,
        person: 'Test',
        company: null,
        memberUserId: foreign.user,
      },
    ]);

    await admin`update sponsor_roster_entries set first_name = null, last_name = null,
      email_normalized = null, revoked_at = now(), revoked_reason = 'left'
      where tenant_id = ${scope.tenant} and id = ${scope.sponsor_roster_entries}`;
    expect(await listNamedRenewalNotices(authority, 3)).toEqual([
      { ...company, person: null, memberUserId: null },
      ownRows[1],
      ownRows[2],
    ]);
    await expectDeniedReaders(listNamedRenewalNotices, fixture);
  }),
  120_000
);
