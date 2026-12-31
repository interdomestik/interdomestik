import { sql } from 'drizzle-orm';
import { describe, expect, vi } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import { skopjeDate, skopjeDayStart } from '../port/calendar';
import { mailTransports, stubAcceptedMail } from './__tests__/renewal-mail.test-support';
import {
  DAY,
  notices,
  openSwitch,
  restoreStubsAfterEach,
  renewalDatabaseCase,
  seedMember,
  stageRow,
  tenantA,
} from './__tests__/renewal-notices.test-support';

restoreStubsAfterEach(() => vi.restoreAllMocks());

/**
 * The database clock and its Skopje day. The day must not change during the case, so within the
 * last three minutes before midnight it waits for the next day.
 */
async function databaseDay(admin: Parameters<typeof openSwitch>[0]) {
  const read = async () => {
    const [row] = await admin<{ ms: string }[]>`
      select floor(extract(epoch from clock_timestamp()) * 1000)::text as ms`;
    return Number(row.ms);
  };
  let now = await read();
  const left = skopjeDayStart(skopjeDate(new Date(now)), 1).getTime() - now;
  if (left < 180_000) {
    await new Promise(resolve => setTimeout(resolve, left + 1000));
    now = await read();
  }
  return skopjeDate(new Date(now));
}

describe.each(mailTransports)('renewal last covered day via %s', transport => {
  renewalDatabaseCase(
    'sends on the last covered day and never after it, although an older row still gives access',
    async ({ fixture: { admin } }) => {
      const tenantId = `${tenantA}-day-${transport}`;
      const pastQueued = `past-queued-${transport}`;
      const pastClaimed = `past-claimed-${transport}`;
      const last = `last-day-${transport}`;
      const today = await databaseDay(admin);
      const yesterday = skopjeDate(new Date(skopjeDayStart(today).getTime() - 1));
      const laterToday = new Date(skopjeDayStart(today, 1).getTime() - 1000);
      const tomorrowMidday = new Date(skopjeDayStart(today, 1).getTime() + DAY / 2);
      // An end at a clock time today: yesterday was the last covered day, access lasts until then.
      for (const member of [pastQueued, pastClaimed]) {
        await seedMember(admin, tenantId, member, laterToday);
      }
      await seedMember(admin, tenantId, last, tomorrowMidday);
      await openSwitch(admin, tenantId);
      const insert = (member: string, periodEnd: string) => {
        const subscriptionId = `sub-${member}`;
        return admin`insert into membership_renewal_notices
      (id, tenant_id, member_user_id, subscription_id, period_end)
      values (${member}, ${tenantId}, ${member}, ${subscriptionId}, ${periodEnd}::date)`;
      };
      await insert(pastQueued, yesterday);
      await insert(pastClaimed, today);
      await insert(last, today);
      const find = async (member: string) =>
        (await notices(admin)).find(row => row.member_user_id === member)!;
      const move = async (member: string, end: Date, periodEnd: string) => {
        const { id } = await find(member);
        await admin`update subscriptions set current_period_end = ${end.toISOString()}::timestamp
      where user_id = ${member}`;
        await stageRow(
          admin,
          () => admin`update membership_renewal_notices set period_end = ${periodEnd}::date
        where id = ${id}`
        );
      };

      const { createExpiryDeliveryWorker } = await import('../expiry-deliveries');
      const provider = stubAcceptedMail(transport);
      const authority = paymentPortTestScheduledAuthority(tenantId);
      const worker = createExpiryDeliveryWorker({
        transport,
        timeoutMs: 500,
        finishReserveMs: 1000,
        render: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
      });
      const refused = { ok: false, code: 'period_unavailable' };

      // A lock wait can carry a write across midnight after the check: the write itself refuses.
      const { withTenantAuthority } =
        await import('@interdomestik/database/tenant-authority-context');
      const queries = await import('../expiry-deliveries/delivery-queries');
      const token = '00000000-0000-4000-8000-000000000001';
      const claimWithoutCheck = (periodId: string) =>
        withTenantAuthority(authority, async tx => {
          const locked = (await queries.lockDeliveryInTx(tx, { tenantId, periodId }))!;
          const lease = { token, expiresAt: locked.clock + 600_000 };
          return queries.saveDeliveryInTx(
            tx,
            locked,
            { ...locked.metadata, state: 'claimed', attempts: 1, nextAttemptAt: null, lease },
            { leaseToken: null, timeoutMs: 500, finishReserveMs: 1000 }
          );
        });
      const authorizeWithoutCheck = (periodId: string, leaseToken: string) =>
        withTenantAuthority(authority, async tx => {
          const locked = (await queries.lockDeliveryInTx(tx, { tenantId, periodId }))!;
          const authorizedAt = locked.clock;
          const authorization = {
            leaseToken,
            authorizedAt,
            transportDeadline: authorizedAt + 1000,
          };
          return queries.saveDeliveryInTx(
            tx,
            locked,
            { ...locked.metadata, authorization },
            { leaseToken, timeoutMs: 500, finishReserveMs: 1000 }
          );
        });
      expect(await claimWithoutCheck((await find(pastQueued)).id)).toBeNull();
      expect(await find(pastQueued)).toMatchObject({ state: 'queued', attempts: 0 });

      // Claim: the day has passed, the instant has not.
      expect(await worker.claim(authority, (await find(pastQueued)).id)).toEqual(refused);

      // Authorization: claimed on the last covered day, and the day passes before the send.
      await move(pastClaimed, tomorrowMidday, today);
      const claim = await worker.claim(authority, (await find(pastClaimed)).id);
      if (!claim.ok) throw new Error('claim failed');
      await move(pastClaimed, laterToday, yesterday);
      const claimed = (await find(pastClaimed)).id;
      expect(await authorizeWithoutCheck(claimed, claim.claim.leaseToken)).toBeNull();
      expect(await worker.dispatch(authority, claim.claim)).toEqual(refused);
      expect(provider).not.toHaveBeenCalled();
      for (const member of [pastQueued, pastClaimed]) {
        expect(await find(member)).toMatchObject({
          state: 'skipped',
          last_error_code: 'period_ended',
        });
      }

      // On the last covered day itself the notice still goes out.
      const live = await worker.claim(authority, (await find(last)).id);
      if (!live.ok) throw new Error('claim failed');
      expect(await worker.dispatch(authority, live.claim)).toEqual({ ok: true, state: 'sent' });
      expect(provider.sentTo()).toEqual([`${last}@example.test`]);
    },
    400_000
  );

  renewalDatabaseCase(
    'returns the real authorization statement clock with its fractional milliseconds',
    async ({ fixture: { admin } }) => {
      const tenantId = `${tenantA}-clock-${transport}`;
      // The clock proof can run across midnight: keep the notice eligible through tomorrow.
      const [{ lastDay }] = await admin<{ lastDay: string }[]>`
        select ((statement_timestamp() at time zone 'Europe/Skopje')::date + 1)::text as "lastDay"`;
      const end = skopjeDayStart(lastDay, 1);
      const { withTenantAuthority } =
        await import('@interdomestik/database/tenant-authority-context');
      const queries = await import('../expiry-deliveries/delivery-queries');
      const { createExpiryDeliveryWorker } = await import('../expiry-deliveries');
      const authority = paymentPortTestScheduledAuthority(tenantId);
      const worker = createExpiryDeliveryWorker({
        transport,
        timeoutMs: 500,
        finishReserveMs: 1000,
        render: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
      });
      // Observe the same SQL statement from a scratch trigger, inside the restricted transaction.
      await admin.unsafe(`
      create or replace function capture_renewal_test_clock() returns trigger language plpgsql as $$
      begin
        perform set_config('renewal_test.authorization_sample',
          (extract(epoch from statement_timestamp()) * 1000)::text, true);
        return new;
      end $$;
      create or replace trigger capture_renewal_test_clock before update on membership_renewal_notices
      for each row when (old.authorized_at is null and new.authorized_at is not null)
      execute function capture_renewal_test_clock();
    `);
      let witnessedFraction = false;
      for (let index = 0; index < 4 && !witnessedFraction; index += 1) {
        const member = `clock-${transport}-${index}`;
        const subscriptionId = `sub-${member}`;
        await seedMember(admin, tenantId, member, end);
        if (index === 0) await openSwitch(admin, tenantId);
        const [{ id: periodId }] = await admin<{ id: string }[]>`
          insert into membership_renewal_notices (tenant_id, member_user_id, subscription_id, period_end)
          values (${tenantId}, ${member}, ${subscriptionId}, ${lastDay}::date) returning id`;
        const claim = await worker.claim(authority, periodId);
        if (!claim.ok) throw new Error(claim.code);
        const { leaseToken } = claim.claim;
        await withTenantAuthority(authority, async tx => {
          const locked = (await queries.lockDeliveryInTx(tx, { tenantId, periodId }))!;
          const authorization = {
            leaseToken,
            authorizedAt: locked.clock,
            transportDeadline: locked.clock + 500,
          };
          const saved = await queries.saveDeliveryInTx(
            tx,
            locked,
            { ...locked.metadata, authorization },
            { leaseToken, timeoutMs: 500, finishReserveMs: 1000 }
          );
          const [sample] = await tx.execute<{ ms: string }>(sql`
          select current_setting('renewal_test.authorization_sample') as ms`);
          const clock = Number(sample.ms);
          expect(saved?.clock).toBe(clock);
          witnessedFraction = !Number.isInteger(clock);
        });
      }
      expect(witnessedFraction).toBe(true);
    },
    400_000
  );
});
