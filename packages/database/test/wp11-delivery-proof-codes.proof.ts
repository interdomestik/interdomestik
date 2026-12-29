import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import { mintTenantAuthority } from '../src/tenant-authority';
import { runSequentially } from './in-order';
import { withOutcomeRuntime } from './wp11-outcome-runtime.proof';
import { home } from './wp11-delivery-outcomes-hold.proof';

const proven = [
  'facts_unavailable',
  'render_failed',
  'transport_deadline_elapsed',
  'recipient_missing',
  'recipient_changed',
  'recipient_unverified',
  'recipient_locale_unavailable',
  'email_suppressed',
  'email_unconfigured',
  'missing_vapid',
  'transport_unavailable',
  'lease_expired',
  'smtp_pre_acceptance',
  'smtp_unreachable',
  'resend_pre_acceptance',
  'resend_rejected',
  'push_rejected',
  'subscription_gone',
];
const unknown = [
  'timeout',
  'smtp_ambiguous',
  'resend_ambiguous',
  'resend_unknown',
  'email_failed',
  'push_unknown',
  'push_failed',
  'provider_failed',
  'acceptance_unknown',
  'finish_missing',
  'dispatch_authorized',
  'send_failed',
  'send_exception',
  'transport_failed',
  'smtp_rejected',
  'brand_new_code',
  null,
];

async function seed(
  admin: Sql,
  state: 'failed' | 'queued' | 'claimed',
  code: string | null,
  attempts = 2
) {
  const id = randomUUID();
  await admin`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, facts,
      state, attempts, lease_until, terminal_at, last_error_code)
    values (${id}, ${home}, ${id}, 'claim_submitted', 'email', ${home + '-user'},
      ${home + '-claim'}, '{}', ${state}::text, ${attempts},
      case when ${state}::text='claimed' then clock_timestamp()-interval '1 minute' end,
      case when ${state}::text='failed' then clock_timestamp() end, ${code})`;
  return id;
}

async function proveReaderAndRedrive(admin: Sql) {
  const { projectClaimDeliveries, redriveNotificationDelivery } =
    await import('../../domain-communications/src/notification-deliveries/failed');
  const authority = mintTenantAuthority({
    tenantId: home,
    purpose: 'session',
    principal: { userId: home + '-user', role: 'tenant_admin', branchId: null, agentId: null },
  });
  await runSequentially([...proven, ...unknown], async code => {
    const id = await seed(admin, 'failed', code);
    const isProven = code !== null && proven.includes(code);
    await withOutcomeRuntime(
      home,
      async tx => {
        const failed = await projectClaimDeliveries(tx, { status: 'failed', limit: 50 });
        const held = await projectClaimDeliveries(tx, { status: 'unconfirmed', limit: 50 });
        const failedItem = failed.find(row => row.id === id);
        const heldItem = held.find(row => row.id === id);
        const redrive = isProven && code !== 'subscription_gone';
        assert.equal(Boolean(failedItem), isProven, String(code));
        if (isProven) {
          assert.equal(heldItem, undefined, String(code));
          assert.equal(failedItem?.redrive, redrive, String(code));
        } else {
          assert.equal(heldItem?.cause, code === 'finish_missing' ? code : 'acceptance_unknown');
          assert.equal(heldItem?.redrive, false);
        }
        assert.equal(await redriveNotificationDelivery(tx, id), redrive, String(code));
      },
      authority
    );
  });
}

async function proveClaimMatrix(admin: Sql) {
  const { claimNotificationDelivery, refundNotificationAttempt } =
    await import('../../domain-communications/src/notification-deliveries/store');
  const { dispatchNotificationDeliveries } =
    await import('../../domain-claims/src/claims/notification-delivery-runner');
  const authority = mintTenantAuthority({ tenantId: home, purpose: 'scheduled-work' });
  const claim = (id: string) =>
    withOutcomeRuntime(home, tx => claimNotificationDelivery(tx, home, [id]));
  let providerCalls = 0;
  const run = (id: string) =>
    dispatchNotificationDeliveries(
      authority,
      {
        appOrigin: () => 'https://example.test',
        emailTransports: () => ['smtp'],
        sendEmail: transport => {
          providerCalls++;
          return Promise.resolve({ ok: true, transport });
        },
      },
      { ids: [id] }
    );

  await runSequentially([...proven, ...unknown], async code => {
    const id = await seed(admin, 'queued', code);
    if (code !== null && proven.includes(code)) {
      assert.equal((await claim(id))?.status, 'claimed', code);
      return;
    }
    assert.deepEqual((await run(id)).failures, [{ id, code: 'acceptance_unknown' }]);
    assert.equal((await run(id)).unconfirmed, 0);
    await assertHeld(admin, id, 'acceptance_unknown');
  });
  await runSequentially([null, ...proven], async code => {
    const id = await seed(admin, 'claimed', code);
    assert.equal((await claim(id))?.status, 'claimed', String(code));
  });
  const lost = await seed(admin, 'claimed', null, 1);
  await withOutcomeRuntime(home, async tx => {
    const claimed = await claimNotificationDelivery(tx, home, [lost]);
    assert.ok(claimed?.status === 'claimed');
    assert.equal(await refundNotificationAttempt(tx, claimed.row), true);
  });
  const [refunded] =
    await admin`select state, attempts, last_error_code from notification_deliveries where id=${lost}`;
  assert.deepEqual(refunded, { state: 'queued', attempts: 1, last_error_code: 'lease_expired' });
  assert.equal((await claim(lost))?.status, 'claimed');
  assert.equal(providerCalls, 0);
  const fresh = await seed(admin, 'queued', null, 0);
  await admin`update "user" set "emailVerified"=true where id=${home + '-user'}`;
  assert.equal((await run(fresh)).sent, 1);
  assert.equal(providerCalls, 1);
}

async function assertHeld(admin: Sql, id: string, code: string) {
  const [row] =
    await admin`select state, last_error_code from notification_deliveries where id=${id}`;
  assert.deepEqual(row, { state: 'failed', last_error_code: code });
  const audit = await admin`select metadata from audit_log
    where tenant_id=${home} and entity_id=${id} and action='notification.delivery_failed'`;
  assert.deepEqual(
    [...audit],
    [
      {
        metadata: {
          kind: 'claim_submitted',
          code,
          disposition: 'unconfirmed',
        },
      },
    ]
  );
}

async function proveRunRecord(admin: Sql) {
  const { claimNotificationDelivery } =
    await import('../../domain-communications/src/notification-deliveries/store');
  const { recordScheduledJobRun, readScheduledJobRuns } = await import('../src/scheduled-job-runs');
  const authority = mintTenantAuthority({ tenantId: home, purpose: 'scheduled-work' });
  const verifyCode = (code: string) =>
    withOutcomeRuntime(
      home,
      async tx => {
        await recordScheduledJobRun(tx, authority, 'wp11-proof', [code]);
        const runs = await readScheduledJobRuns(tx, authority);
        assert.deepEqual(runs.find(row => row.jobId === 'wp11-proof')?.lastFailureCauses, [code]);
      },
      authority
    );
  await runSequentially([...proven, 'acceptance_unknown'], verifyCode);
  await runSequentially([1, 7, 8], async attempts => {
    const id = await seed(admin, 'claimed', 'dispatch_authorized', attempts);
    const claim = () => withOutcomeRuntime(home, tx => claimNotificationDelivery(tx, home, [id]));
    const outcome = await claim();
    assert.deepEqual(outcome, { id, status: 'unconfirmed', code: 'finish_missing' });
    assert.equal(await claim(), null);
    assert.ok(outcome && outcome.status !== 'claimed');
    await assertHeld(admin, id, outcome.code);
    await verifyCode(outcome.code);
  });
}

export async function proveClosedDeliveryCodes(admin: Sql) {
  await proveReaderAndRedrive(admin);
  await proveClaimMatrix(admin);
  await proveRunRecord(admin);
}
