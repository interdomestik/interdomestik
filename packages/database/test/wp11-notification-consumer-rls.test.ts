import { overlap } from './pool-proof.fixture';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import type postgres from 'postgres';
import type { dispatchNotificationDeliveries } from '../../domain-claims/src/claims/notification-delivery-runner';
import type { TenantAuthority } from '../src/tenant-authority';
import { gate } from './wp11-claim-status-rls.fixture';
import {
  proveMalformedFacts,
  proveStaffRouting,
  proveStaleBoundary,
  proveTargetedKick,
} from './wp11-notification-consumer-rls.proofs';
import {
  restricted,
  role,
  withNotificationDeliveriesFixture,
  type Rows,
} from './wp11-notification-deliveries-rls.fixture';
import { proveFailedDeliveryList } from './wp11-notification-failure-list.proof';

overlap('wp11-notification-consumer-rls', 2);
async function provePushRetirement(
  client: postgres.Sql,
  a: Rows,
  authority: TenantAuthority,
  dispatch: typeof dispatchNotificationDeliveries
) {
  const retired = randomUUID();
  const replaced = randomUUID();
  const retiredEndpoint = 'https://push.example.test/retired';
  const replacedEndpoint = 'https://push.example.test/replaced';
  await client`insert into push_subscriptions (id, tenant_id, user_id, endpoint, auth, p256dh, updated_at)
    values (${retired}, ${a.tenant}, ${a.user}, ${retiredEndpoint}, 'auth', 'key', clock_timestamp()),
           (${replaced}, ${a.tenant}, ${a.user}, ${replacedEndpoint}, 'auth', 'key', clock_timestamp())`;
  const ids = [randomUUID(), randomUUID()] as const;
  await client`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id,
      push_subscription_id, subject_message_id, facts)
    values (${ids[0]}, ${a.tenant}, ${ids[0]}, 'claim_message_to_member', 'push', ${a.user}, ${a.claim},
      ${retired}, ${a.message}, '{"previewRestricted":true}'),
      (${ids[1]}, ${a.tenant}, ${ids[1]}, 'claim_message_to_member', 'push', ${a.user}, ${a.claim},
      ${replaced}, ${a.message}, '{"previewRestricted":true}')`;
  const outcome = await dispatch(
    authority,
    {
      appOrigin: () => 'https://example.test',
      pushConfigured: () => true,
      sendPush: async subscription => {
        const refreshed = subscription.endpoint === replacedEndpoint;
        if (refreshed) {
          await client`update push_subscriptions set updated_at=updated_at
            where id=${replaced}`;
        }
        return {
          ok: false,
          retryable: false,
          ambiguous: false,
          preAcceptance: true,
          code: 'subscription_gone',
          detail: refreshed ? 'web-push 410' : 'web-push 404',
        };
      },
    },
    { ids }
  );
  assert.equal(outcome.failed, 2);
  assert.deepEqual(
    outcome.failures.map(failure => failure.code),
    ['subscription_gone', 'subscription_gone']
  );
  const rows = await restricted(
    client,
    a.tenant,
    async tx => tx`select id from push_subscriptions where id in (${retired}, ${replaced})`
  );
  assert.deepEqual([...rows], [{ id: replaced }]);
  return ids;
}

async function proveLostClaimFinish(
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
  const kick = () =>
    dispatchNotificationDeliveries(
      authority,
      {
        appOrigin: () => 'https://example.test',
        emailTransports: () => ['smtp'],
        sendEmail: async transport => {
          calls++;
          const [row] = await client`select dispatch_authorized_at
        from notification_deliveries where id=${id}`;
          assert.ok(
            row.dispatch_authorized_at,
            'dispatch authorization must commit before transport'
          );
          await client`update notification_deliveries set lease_until=clock_timestamp()-interval '1 second'
        where id=${id}`;
          return { ok: true, transport };
        },
      },
      { ids: [id] }
    );
  assert.equal((await kick()).lease_lost, 1);
  const held = await withTenantAuthority(admin, tx =>
    projectClaimDeliveries(tx, { limit: 25, status: 'unconfirmed' })
  );
  assert.equal(held.find(row => row.id === id)?.cause, 'finish_missing');
  assert.equal((await kick()).unconfirmed, 1);
  assert.equal(await withTenantAuthority(admin, tx => redriveNotificationDelivery(tx, id)), false);
  assert.equal(calls, 1);
}

async function proveConsumer(client: postgres.Sql, a: Rows, b: Rows) {
  await client.unsafe(
    `grant select on public."user", public.claim, public.claim_messages to ${role}`
  );
  await client.unsafe(`grant insert on public.audit_log to ${role}`);
  await client.unsafe(`grant select on public.user_notification_preferences to ${role}`);
  await client.unsafe(`grant select, delete on public.push_subscriptions to ${role}`);
  const { mintTenantAuthority } = await import('../src/tenant-authority');
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  const {
    enqueueNotificationDelivery,
    listFailedNotificationDeliveries,
    redriveNotificationDelivery,
  } = await import('../../domain-communications/src/notification-deliveries');
  const { dispatchNotificationDeliveries, runNotificationDeliveries } =
    await import('../../domain-claims/src/claims/notification-delivery-runner');
  const { claimNotificationDelivery, refundNotificationAttempt } =
    await import('../../domain-communications/src/notification-deliveries/store');
  const authority = mintTenantAuthority({ tenantId: a.tenant, purpose: 'scheduled-work' });

  await client`update notification_deliveries set next_attempt_at=now()+interval '1 hour'
      where id=${a.delivery}`;
  assert.equal(
    await withTenantAuthority(authority, tx => claimNotificationDelivery(tx, a.tenant)),
    null,
    'A queued delivery must remain unclaimed before next_attempt_at'
  );
  await client`update notification_deliveries set next_attempt_at=created_at
      where id=${a.delivery}`;

  const anotherId = randomUUID();
  const enqueue = {
    id: anotherId,
    tenantId: a.tenant,
    kind: 'claim_submitted',
    channel: 'email',
    claimId: a.claim,
    recipientUserId: a.user,
  } as const;
  assert.equal(
    await withTenantAuthority(authority, tx => enqueueNotificationDelivery(tx, enqueue)),
    anotherId
  );
  assert.equal(
    await withTenantAuthority(authority, tx =>
      enqueueNotificationDelivery(tx, { ...enqueue, id: randomUUID() })
    ),
    null
  );

  const locked = gate();
  const release = gate();
  const first = withTenantAuthority(authority, async tx => {
    const claimed = await claimNotificationDelivery(tx, a.tenant, [a.delivery, anotherId]);
    assert.ok(claimed?.status === 'claimed');
    assert.equal(claimed.row.id, a.delivery);
    locked.open();
    await release.promise;
  });
  let peer: ReturnType<typeof claimNotificationDelivery> | undefined;
  const stopWaiting = new AbortController();
  try {
    await Promise.race([locked.promise, first]);
    peer = withTenantAuthority(authority, tx =>
      claimNotificationDelivery(tx, a.tenant, [a.delivery, anotherId])
    );
    const parallel = await Promise.race([
      peer,
      once(AbortSignal.timeout(4000), 'abort', { signal: stopWaiting.signal }).then(() =>
        assert.fail('Second worker waited for an already locked delivery')
      ),
    ]);
    assert.ok(parallel?.status === 'claimed');
    assert.equal(parallel.row.id, anotherId);
    release.open();
    await first;
  } finally {
    stopWaiting.abort();
    release.open();
    await Promise.allSettled(peer ? [first, peer] : [first]);
  }

  await client`update notification_deliveries set state='claimed', attempts=7,
      lease_until=clock_timestamp()-interval '1 minute' where id=${a.delivery}`;
  const sendEmail = (transport: 'smtp' | 'resend') =>
    Promise.resolve({ ok: true as const, transport });
  const run = await runNotificationDeliveries(authority, {
    appOrigin: () => 'https://example.test',
    emailTransports: () => ['smtp'],
    sendEmail,
  });
  assert.equal(run.sent, 1);
  const [sent] = await restricted(
    client,
    a.tenant,
    async tx =>
      tx`select state, attempts, lease_until from notification_deliveries where id=${a.delivery}`
  );
  assert.deepEqual(sent, { state: 'sent', attempts: 8, lease_until: null });

  await client`update notification_deliveries set state='claimed', attempts=7, transport='smtp',
      lease_until=clock_timestamp()-interval '1 minute' where id=${anotherId}`;
  await withTenantAuthority(authority, async tx => {
    const claim = await claimNotificationDelivery(tx, a.tenant, [anotherId]);
    assert.ok(claim?.status === 'claimed');
    assert.equal(claim.row.attempts, 8);
    assert.ok(await refundNotificationAttempt(tx, claim.row));
  });
  const [refunded] = await restricted(
    client,
    a.tenant,
    async tx =>
      tx`select state, attempts, lease_until, transport from notification_deliveries where id=${anotherId}`
  );
  assert.deepEqual(refunded, {
    state: 'queued',
    attempts: 7,
    lease_until: null,
    transport: 'smtp',
  });

  await client`update notification_deliveries set state='failed', attempts=8,
      terminal_at=clock_timestamp(), last_error_code='smtp_rejected' where id=${anotherId}`;
  const admin = mintTenantAuthority({
    tenantId: a.tenant,
    purpose: 'session',
    principal: { userId: a.user, role: 'tenant_admin', branchId: null, agentId: null },
  });
  const redrive = () =>
    withTenantAuthority(admin, tx =>
      redriveNotificationDelivery(tx, anotherId, { actorId: a.user, actorRole: 'tenant_admin' })
    );
  const outcomes = await Promise.all([redrive(), redrive()]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  const [redriven] = await client`select state, attempts, transport, terminal_at
      from notification_deliveries where id=${anotherId}`;
  assert.deepEqual(redriven, {
    state: 'queued',
    attempts: 0,
    transport: 'smtp',
    terminal_at: null,
  });
  const audits = await client`select actor_id from audit_log
      where entity_id=${anotherId} and action='notification.delivery_redriven'`;
  assert.deepEqual([...audits], [{ actor_id: a.user }]);

  await proveTargetedKick(client, a, anotherId, admin, dispatchNotificationDeliveries);
  const failedIds = await provePushRetirement(client, a, authority, dispatchNotificationDeliveries);
  await proveFailedDeliveryList(client, a, b, failedIds, () =>
    withTenantAuthority(admin, tx => listFailedNotificationDeliveries(tx, { limit: 50 }))
  );
  await proveStaleBoundary(client, a, authority);
  await proveStaffRouting(client, a, b, authority, dispatchNotificationDeliveries);
  await proveMalformedFacts(client, a, authority, dispatchNotificationDeliveries);
  await proveLostClaimFinish(client, a, authority, admin);
}

test('WP-11 delivery consumer schedules, kicks, checks expiry and routing, retires push, refunds and re-drives under the restricted role', async t => {
  await withNotificationDeliveriesFixture(t, proveConsumer);
});
