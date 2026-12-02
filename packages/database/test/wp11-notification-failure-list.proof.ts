import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import type { listFailedNotificationDeliveries } from '../../domain-communications/src/notification-deliveries';
import type { Rows } from './wp11-notification-deliveries-rls.fixture';

export async function proveFailedDeliveryList(
  client: postgres.Sql,
  current: Rows,
  foreign: Rows,
  [retiredId, replacedId]: readonly [string, string],
  listFailed: () => ReturnType<typeof listFailedNotificationDeliveries>
) {
  const queuedId = randomUUID();
  const foreignFailedId = randomUUID();
  await client`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, subject_message_id,
      facts, state, attempts, terminal_at, last_error_code, last_error_detail)
    values
      (${queuedId}, ${current.tenant}, ${queuedId}, 'claim_message_to_member', 'email',
       ${current.user}, ${current.claim}, ${current.message}, '{"previewRestricted":true}',
       'queued', 0, null, null, null),
      (${foreignFailedId}, ${foreign.tenant}, ${foreignFailedId}, 'claim_message_to_member', 'email',
       ${foreign.user}, ${foreign.claim}, ${foreign.message}, '{"previewRestricted":true}',
       'failed', 1, clock_timestamp(), 'smtp_rejected', 'synthetic foreign failure')`;

  const { items } = await listFailed();
  for (const [id, detail] of [
    [retiredId, 'web-push 404'],
    [replacedId, 'web-push 410'],
  ] as const) {
    const matching = items.filter(item => item.id === id);
    assert.equal(matching.length, 1);
    const [item] = matching;
    assert.equal(item.claimId, current.claim);
    assert.equal(item.channel, 'push');
    assert.equal(item.attempts, 1);
    assert.ok(item.terminalAt);
    assert.equal(item.lastErrorCode, 'subscription_gone');
    assert.equal(item.lastErrorDetail, detail);
  }
  assert.ok(!items.some(item => item.id === queuedId), 'the list excludes queued deliveries');
  assert.ok(
    !items.some(item => item.id === foreignFailedId),
    'the list excludes failed deliveries from another tenant'
  );
}
