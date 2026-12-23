import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import {
  DAY,
  expectDenied,
  notices,
  openSwitch,
  seedMember,
  tenantA,
  tenantB,
  restoreStubsAfterEach,
  rlsRun,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach();

it(
  'derives identity and timestamps in the database and refuses forged inserts under the runtime role',
  rlsRun(async ({ admin }) => {
    const real = Date.now();
    await seedMember(admin, tenantA, 'member-a', new Date(real + 10 * DAY));
    await seedMember(admin, tenantB, 'member-b', new Date(real + 10 * DAY));
    const { withTenantAuthority } =
      await import('@interdomestik/database/tenant-authority-context');
    const { sql } = await import('@interdomestik/database');
    const a = paymentPortTestScheduledAuthority(tenantA);
    const b = paymentPortTestScheduledAuthority(tenantB);
    const run = (authority: typeof a, statement: ReturnType<typeof sql>) =>
      withTenantAuthority(authority, tx => tx.execute(statement));
    const insert = (tenant: string, member: string, nextAttempt: string, period = '2027-01-01') =>
      sql.raw(`insert into membership_renewal_notices
      (id, tenant_id, member_user_id, subscription_id, period_end, created_at,
       next_attempt_at, state, attempts)
      values ('chosen-id', '${tenant}', '${member}', 'sub-${member}', '${period}',
       '2000-01-01', ${nextAttempt}, 'queued', 0) returning id`);

    // Every server-owned field is set by the database, whatever the caller sends: a past and a
    // future first-attempt time both become the database time, and so do the id and created_at.
    const [pastRow] = (await run(
      a,
      insert(tenantA, 'member-a', "now() - interval '30 days'", '2027-01-01')
    )) as unknown as { id: string }[];
    const [futureRow] = (await run(
      b,
      insert(tenantB, 'member-b', "now() + interval '30 days'", '2027-01-01')
    )) as unknown as { id: string }[];
    for (const created of [pastRow, futureRow]) {
      expect(created.id).not.toBe('chosen-id');
      const [row] = await admin<{ exact: boolean; fresh: boolean }[]>`
      select next_attempt_at = created_at as exact,
        created_at > now() - interval '1 minute' as fresh
      from membership_renewal_notices where id = ${created.id}`;
      expect(row).toEqual({ exact: true, fresh: true });
    }

    // One notice per tenant and period: a repeat names the tenant-scoped unique constraint.
    await expectDenied(
      run(a, insert(tenantA, 'member-a', 'now()')),
      /membership_renewal_notices_subscription_period_uq/
    );
    expect(await notices(admin)).toHaveLength(2);
    // Writes for another tenant and the closed period branch are refused.
    await expectDenied(run(a, insert(tenantB, 'member-b', 'now()')), /row-level security/);
    // A forged finished state is ignored: the row is created queued, with nothing finished.
    await run(
      a,
      sql.raw(`insert into membership_renewal_notices
      (id, tenant_id, member_user_id, subscription_id, period_end, state, terminal_at, attempts)
      values ('x', '${tenantA}', 'member-a', 'sub-member-a', '2027-02-01', 'sent', now(), 5)`)
    );
    const [forged] = await admin<{ state: string; attempts: number; finished: boolean }[]>`
    select state, attempts, terminal_at is not null as finished
    from membership_renewal_notices where period_end = '2027-02-01'`;
    expect(forged).toEqual({ state: 'queued', attempts: 0, finished: false });
    await expectDenied(
      run(
        a,
        sql.raw(`insert into membership_renewal_notices
      (id, tenant_id, member_user_id, period_id, period_end)
      values ('y', '${tenantA}', 'member-a', gen_random_uuid(), '2027-02-01')`)
      ),
      /row-level security/
    );
    await expectDenied(run(a, sql`delete from membership_renewal_notices`), /./);
    await expectDenied(
      run(a, sql`update membership_renewal_notices set period_end = '2030-01-01'`),
      /permission denied/
    );
    await expectDenied(
      run(a, sql`update membership_renewal_notices set state = 'bogus'`),
      /Invalid membership renewal notice transition|state_ck/
    );
  }),
  120_000
);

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
