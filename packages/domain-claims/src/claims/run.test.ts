import { ambiguous, mocks, refused, setup } from './run-dispatch.test-support';
import { describe, expect, it } from 'vitest';
import {
  enqueueNotificationDelivery,
  redriveNotificationDelivery,
} from '@interdomestik/domain-communications/notification-deliveries';
import { delivery, start, timestamp } from './run.test-support';
import {
  claimNotificationDelivery,
  finishNotificationDelivery,
  refundNotificationAttempt,
  writeNotificationTransport,
  deliveryFailure,
} from '@interdomestik/domain-communications/notification-deliveries/worker';

async function expectUnconfirmedOnce(schedule: ReturnType<typeof setup>['schedule']) {
  for (const expected of [{ unconfirmed: 1, failed: 0 }, { unconfirmed: 0 }]) {
    await expect(schedule()).resolves.toMatchObject(expected);
  }
}

describe('delivery state and leases', () => {
  it('leaves early work alone and only claims with enough scheduled time', async () => {
    const row = delivery({ nextAttemptAt: timestamp(start + 1) });
    const h = setup(row);
    expect((await h.schedule()).sent).toBe(0);
    expect(h.queries).toHaveLength(1);
    expect(h.queries[0]).toContain('"notification_deliveries"."next_attempt_at" <= now()');
    h.setClock(start + 1);
    await h.schedule(89_999);
    expect(h.queries).toHaveLength(1);
    expect(row.attempts).toBe(0);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it('holds timeouts and untyped failures, including on a later kick', async () => {
    const retry = delivery({ attempts: 2, lastErrorCode: 'lease_expired' });
    const terminal = delivery({ id: 'terminal' });
    const h = setup(retry, terminal);
    h.sendEmail
      .mockResolvedValueOnce(ambiguous)
      .mockResolvedValueOnce({ ok: false, code: 'rejected', retryable: false });
    expect(await h.schedule()).toMatchObject({ unconfirmed: 2, queued: 0 });
    expect(retry).toMatchObject({
      state: 'failed',
      attempts: 3,
      leaseUntil: null,
      lastErrorCode: 'acceptance_unknown',
    });
    expect(terminal).toMatchObject({ state: 'failed', lastErrorCode: 'acceptance_unknown' });
    h.setClock(start + 3_600_000);
    expect(await redriveNotificationDelivery(h.tx, retry.id)).toBe(false);
    await h.kick();
    expect(h.sendEmail).toHaveBeenCalledTimes(2);
  });

  it('keeps the eighth provider failure and audits once even when it was a definite refusal', async () => {
    const row = delivery({ attempts: 7, lastErrorCode: 'lease_expired' });
    const h = setup(row);
    h.sendEmail.mockResolvedValue(refused);
    expect(await h.schedule()).toMatchObject({ failed: 1 });
    expect(row).toMatchObject({
      state: 'failed',
      attempts: 8,
      lastErrorCode: refused.code,
      transport: null,
    });
    expect(h.sendEmail).toHaveBeenCalledOnce();
    expect(h.audit).toMatchObject([
      { action: 'notification.delivery_failed', metadata: { code: refused.code } },
    ]);
  });

  it('reclaims an expired pre-dispatch lease and fences the previous worker', async () => {
    const expired = timestamp(start - 1);
    const row = delivery({ state: 'claimed', attempts: 3, leaseUntil: expired });
    const h = setup(row);
    const old = { ...row, leaseUntil: expired };
    const claim = await claimNotificationDelivery(h.tx, row.tenantId);
    expect(claim).toMatchObject({
      status: 'claimed',
      row: { attempts: 4, leaseUntil: timestamp(start + 600_000), lastErrorCode: null },
    });
    expect(
      await finishNotificationDelivery(h.tx, old, { ok: true, transport: 'smtp' }, 'mk', 'smtp', [
        'smtp',
      ])
    ).toBe('lease_lost');
    expect(row.state).toBe('claimed');
  });

  it('holds a lost finish after dispatch authorization without a second provider call', async () => {
    const row = delivery();
    const h = setup(row);
    h.sendEmail.mockImplementationOnce(() => {
      h.setClock(start + 600_001);
      return Promise.resolve({ ok: true, transport: 'smtp' });
    });
    expect(await h.kick()).toMatchObject({ lease_lost: 1 });
    expect(row).toMatchObject({ state: 'claimed', lastErrorCode: 'dispatch_authorized' });
    expect(await h.schedule()).toMatchObject({ unconfirmed: 1 });
    expect(row).toMatchObject({ state: 'failed', lastErrorCode: 'finish_missing' });
    expect(await redriveNotificationDelivery(h.tx, row.id)).toBe(false);
    expect(h.sendEmail).toHaveBeenCalledOnce();
  });

  it('keeps the committed marker when a second writer tries the same live lease', async () => {
    const row = delivery({ lastErrorCode: 'resend_rejected' });
    const h = setup(row);
    const claim = await claimNotificationDelivery(h.tx, row.tenantId);
    if (claim?.status !== 'claimed') throw new Error('Expected claimed delivery');
    const { row: lease } = claim;
    const deadline = start + 10_000;
    expect(await writeNotificationTransport(h.tx, lease, 'smtp', deadline, () => start)).toEqual({
      expiresAt: start + 259_200_000,
    });
    expect(await writeNotificationTransport(h.tx, lease, 'resend', deadline, () => start)).toBe(
      'lease_lost'
    );
    expect(await refundNotificationAttempt(h.tx, lease)).toBe(false);
    expect(
      await finishNotificationDelivery(
        h.tx,
        lease,
        deliveryFailure('facts_unavailable', true),
        null,
        null,
        []
      )
    ).toBe('lease_lost');
    expect(row).toMatchObject({ transport: 'smtp', lastErrorCode: 'dispatch_authorized' });
  });

  it('audits expired eighth leases without calling a provider', async () => {
    const row = delivery({ state: 'claimed', attempts: 8, leaseUntil: timestamp(start - 1) });
    const h = setup(row);
    expect(await h.schedule()).toMatchObject({
      failed: 1,
      failures: [{ id: row.id, code: 'lease_expired' }],
    });
    expect(row).toMatchObject({
      state: 'failed',
      leaseUntil: null,
      lastErrorCode: 'lease_expired',
    });
    expect(h.audit).toHaveLength(1);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'audits an expired authorized lease at attempt %d once',
    async attempts => {
      const row = delivery({
        state: 'claimed',
        attempts,
        leaseUntil: timestamp(start - 1),
        lastErrorCode: 'dispatch_authorized',
      });
      const h = setup(row);
      await expectUnconfirmedOnce(h.schedule);
      expect(h.audit).toMatchObject([
        {
          action: 'notification.delivery_failed',
          metadata: { code: 'finish_missing', disposition: 'unconfirmed' },
        },
      ]);
      expect(h.sendEmail).not.toHaveBeenCalled();
    }
  );

  it('audits a terminal skip once and leaves a retry without a failure audit', async () => {
    const row = delivery();
    const h = setup(row);
    mocks.prepare
      .mockRejectedValueOnce(new Error('Facts unavailable'))
      .mockResolvedValueOnce({ skip: 'recipient_out_of_scope' });
    expect(await h.schedule()).toMatchObject({ queued: 1 });
    expect(h.audit).toEqual([]);
    h.setClock(Date.parse(row.nextAttemptAt));
    for (const skipped of [1, 0]) {
      await expect(h.schedule()).resolves.toMatchObject({ skipped });
    }
    expect(h.audit).toMatchObject([
      { action: 'notification.delivery_failed', metadata: { code: 'recipient_out_of_scope' } },
    ]);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it('audits a timeout on the eighth attempt once across repeated passes', async () => {
    const h = setup(delivery({ attempts: 7, lastErrorCode: 'lease_expired' }));
    h.sendEmail.mockResolvedValue(ambiguous);
    await expectUnconfirmedOnce(h.schedule);
    expect(h.audit).toMatchObject([
      {
        action: 'notification.delivery_failed',
        metadata: { code: 'timeout', disposition: 'unconfirmed' },
      },
    ]);
    expect(h.sendEmail).toHaveBeenCalledOnce();
  });

  it('deduplicates enqueue and sends once across two concurrent kicks', async () => {
    const h = setup();
    const item = {
      id: 'once',
      tenantId: 'tenant-a',
      claimId: 'claim',
      recipientUserId: 'member',
      kind: 'claim_submitted',
      channel: 'email',
    } as const;
    expect(await enqueueNotificationDelivery(h.tx, item)).toBe('once');
    expect(await enqueueNotificationDelivery(h.tx, { ...item, id: 'duplicate' })).toBeNull();
    await Promise.all([h.kick(['once']), h.kick(['once'])]);
    expect(h.sendEmail).toHaveBeenCalledOnce();
  });

  it('limits both claim branches to the requested kick IDs', async () => {
    const unrelated = delivery({ id: 'early', nextAttemptAt: timestamp(start - 5_000) });
    const row = delivery({ state: 'claimed', attempts: 1, leaseUntil: timestamp(start - 1) });
    const h = setup(unrelated, row);
    expect(await h.kick([row.id])).toMatchObject({ sent: 1 });
    expect(unrelated.attempts).toBe(0);
    expect(h.queries[0]).toMatch(
      /\(\("notification_deliveries"\."state".* or .*\)\) and "notification_deliveries"\."id" in/
    );
  });

  it('lets only one concurrent re-drive update the failed row and retains its pin', async () => {
    const row = delivery({
      state: 'failed',
      attempts: 8,
      transport: 'resend',
      avoidTransport: 'smtp',
      terminalAt: timestamp(start),
      lastErrorCode: 'resend_rejected',
    });
    const h = setup(row);
    const outcomes = await Promise.all([
      redriveNotificationDelivery(h.tx, row.id),
      redriveNotificationDelivery(h.tx, row.id),
    ]);
    expect(outcomes.sort()).toEqual([false, true]);
    expect(row).toMatchObject({
      state: 'queued',
      attempts: 0,
      transport: 'resend',
      avoidTransport: null,
      terminalAt: null,
      lastErrorCode: null,
    });
    expect(h.audit).toMatchObject([{ action: 'notification.delivery_redriven' }]);
  });
});
