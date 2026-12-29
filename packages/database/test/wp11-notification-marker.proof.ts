import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import type { TenantAuthority } from '../src/tenant-authority';
import type { Rows } from './wp11-notification-deliveries-rls.fixture';

export async function proveLostClaimFinish(
  client: postgres.Sql,
  a: Rows,
  authority: TenantAuthority,
  admin: TenantAuthority
) {
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  const { redriveNotificationDelivery, projectClaimDeliveries } =
    await import('../../domain-communications/src/notification-deliveries');
  const { dispatchNotificationDeliveries } =
    await import('../../domain-claims/src/claims/notification-delivery-runner');
  const id = randomUUID();
  await client`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, facts)
    values (${id}, ${a.tenant}, ${id}, 'claim_submitted', 'email', ${a.user}, ${a.claim}, '{}')`;
  let calls = 0;
  let elapsed = 0;
  const kick = () =>
    dispatchNotificationDeliveries(
      authority,
      {
        appOrigin: () => 'https://example.test',
        now: () => elapsed,
        emailTransports: () => ['smtp'],
        sendEmail: async transport => {
          calls++;
          const [row] = await client`select last_error_code
        from notification_deliveries where id=${id}`;
          assert.equal(
            row.last_error_code,
            'dispatch_authorized',
            'The marker must commit before transport'
          );
          await client`update notification_deliveries set lease_until=clock_timestamp()-interval '1 second'
        where id=${id}`;
          // End the first kick's claim window so the second kick proves recovery.
          elapsed += 25_000;
          return { ok: true, transport };
        },
      },
      { ids: [id] }
    );
  assert.equal((await kick()).lease_lost, 1);
  const list = (status: 'failed' | 'unconfirmed') =>
    withTenantAuthority(admin, tx => projectClaimDeliveries(tx, { limit: 25, status }));
  const redrive = () => withTenantAuthority(admin, tx => redriveNotificationDelivery(tx, id));
  assert.equal((await list('unconfirmed')).find(row => row.id === id)?.cause, 'finish_missing');
  assert.ok(!(await list('failed')).some(row => row.id === id));
  assert.equal(await redrive(), false);
  assert.equal((await kick()).unconfirmed, 1);
  const [finished] =
    await client`select state, last_error_code, lease_until from notification_deliveries
    where id=${id}`;
  assert.deepEqual(finished, {
    state: 'failed',
    last_error_code: 'finish_missing',
    lease_until: null,
  });
  assert.equal((await list('unconfirmed')).find(row => row.id === id)?.cause, 'finish_missing');
  assert.ok(!(await list('failed')).some(row => row.id === id));
  assert.equal(await redrive(), false);
  await client`update notification_deliveries set last_error_code='acceptance_unknown' where id=${id}`;
  assert.equal((await list('unconfirmed')).find(row => row.id === id)?.cause, 'acceptance_unknown');
  assert.ok(!(await list('failed')).some(row => row.id === id));
  assert.equal(await redrive(), false);
  await client`update notification_deliveries set last_error_code='dispatch_authorized' where id=${id}`;
  assert.equal(await redrive(), false);
  assert.equal(calls, 1);
}
