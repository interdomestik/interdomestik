import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import { withOutcomeRuntime } from './wp11-delivery-outcomes-commands.proof';
import { home } from './wp11-delivery-outcomes-hold.proof';
import { restricted } from './wp11-notification-deliveries-rls.fixture';

export async function proveClaimDeliveryAudits(admin: Sql) {
  const { projectClaimDeliveries } =
    await import('../../domain-communications/src/notification-deliveries/failed');
  const { claimNotificationDelivery, finishNotificationDelivery, writeNotificationTransport } =
    await import('../../domain-communications/src/notification-deliveries/store');
  const { projectBillingDeliveries } =
    await import('../../domain-membership-billing/src/renewal-notices/merged-deliveries');
  const timeout = randomUUID();
  const expired = randomUUID();
  await admin`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, facts,
      state, attempts, lease_until, transport, last_error_code)
    values (${timeout}, ${home}, ${timeout}, 'claim_submitted', 'email', ${home + '-user'},
      ${home + '-claim'}, '{}', 'queued', 7, null, null, null),
      (${expired}, ${home}, ${expired}, 'claim_submitted', 'email', ${home + '-user'},
      ${home + '-claim'}, '{}', 'claimed', 8, clock_timestamp() - interval '1 minute', 'smtp', 'dispatch_authorized')`;

  const lease = await withOutcomeRuntime(home, async tx => {
    const result = await claimNotificationDelivery(tx, home, [timeout]);
    assert.ok(result?.status === 'claimed');
    assert.equal(result.row.attempts, 8);
    const authorized = await writeNotificationTransport(tx, result.row, 'smtp', 10_000, () => 0);
    assert.equal(typeof authorized, 'object');
    return result.row;
  });
  const finish = () =>
    withOutcomeRuntime(home, tx =>
      finishNotificationDelivery(
        tx,
        lease,
        {
          ok: false,
          code: 'timeout',
          retryable: true,
          ambiguous: true,
          preAcceptance: false,
          detail: 'smtp timeout',
        },
        null,
        'smtp',
        ['smtp']
      )
    );
  assert.equal(await finish(), 'unconfirmed');
  assert.equal(await finish(), 'lease_lost');

  const reap = () => withOutcomeRuntime(home, tx => claimNotificationDelivery(tx, home, [expired]));
  assert.deepEqual(await reap(), { id: expired, status: 'unconfirmed', code: 'finish_missing' });
  assert.equal(await reap(), null);

  await withOutcomeRuntime(home, async tx => {
    const held = await projectClaimDeliveries(tx, { status: 'unconfirmed', limit: 25 });
    assert.equal(held.find(row => row.id === expired)?.cause, 'finish_missing');
    assert.equal(held.find(row => row.id === timeout)?.cause, 'acceptance_unknown');
    const failed = await projectClaimDeliveries(tx, { status: 'failed', limit: 25 });
    assert.ok(!failed.some(row => row.id === expired || row.id === timeout));

    const authority = mintTestTenantAuthority(home, {
      role: 'tenant_admin',
      userId: home + '-user',
      purpose: 'session',
    });
    assert.deepEqual(
      await projectBillingDeliveries(tx, authority, { status: 'failed', limit: 25 }),
      []
    );
    assert.deepEqual(
      await projectBillingDeliveries(tx, authority, { status: 'unconfirmed', limit: 25 }),
      []
    );
  });

  const audits = await restricted(
    admin,
    home,
    tx => tx`select entity_id, metadata
    from audit_log where tenant_id=${home} and action='notification.delivery_failed'
      and entity_id in (${expired}, ${timeout})`
  );
  assert.equal(audits.length, 2);
  assert.deepEqual(audits.find(row => row.entity_id === expired)?.metadata, {
    kind: 'claim_submitted',
    code: 'lease_expired',
    disposition: 'unconfirmed',
  });
  assert.deepEqual(audits.find(row => row.entity_id === timeout)?.metadata, {
    kind: 'claim_submitted',
    code: 'timeout',
    disposition: 'unconfirmed',
  });
}
