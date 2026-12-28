import { ambiguous, refused, resendRefused, setup } from './run-dispatch.test-support';
import { describe, expect, it } from 'vitest';
import { deliveryFailure } from '@interdomestik/domain-communications/notification-deliveries/worker';
import { delivery, start, timestamp } from './run.test-support';

describe('transport selection', () => {
  it('switches after definite refusal, then holds an ambiguous Resend attempt', async () => {
    const row = delivery();
    const h = setup(row);
    h.sendEmail.mockResolvedValueOnce(refused).mockResolvedValueOnce(ambiguous);
    await h.kick();
    expect(row).toMatchObject({
      transport: 'resend',
      avoidTransport: 'smtp',
      attempts: 2,
      state: 'failed',
      lastErrorCode: 'acceptance_unknown',
    });
    h.setClock(start + 3_600_000);
    await h.kick();
    expect(row.state).toBe('failed');
    expect(h.sendEmail.mock.calls.map(call => [call[0], call[3].idempotencyKey])).toEqual([
      ['smtp', row.id],
      ['resend', row.id],
    ]);
  });

  it('backs off after both refusing and never spends a third immediate attempt', async () => {
    const row = delivery();
    const h = setup(row);
    h.sendEmail.mockImplementation(transport =>
      Promise.resolve(transport === 'resend' ? resendRefused : refused)
    );
    await h.kick();
    expect(h.sendEmail.mock.calls.map(call => call[0])).toEqual(['smtp', 'resend']);
    expect(row).toMatchObject({
      state: 'queued',
      attempts: 2,
      transport: null,
      avoidTransport: 'resend',
      nextAttemptAt: timestamp(start + 1_800_000),
    });
  });

  it('does not switch providers or send again after SMTP uncertainty', async () => {
    const row = delivery();
    const h = setup(row);
    h.sendEmail.mockResolvedValue(ambiguous);
    expect(await h.kick()).toMatchObject({ unconfirmed: 1 });
    h.emailTransports.mockReturnValue(['resend']);
    h.setClock(start + 3_600_000);
    await h.kick();
    expect(h.sendEmail).toHaveBeenCalledOnce();
    expect(row).toMatchObject({ state: 'failed', transport: 'smtp' });
  });

  it.each([
    ['smtp', 'smtp'],
    ['resend', 'smtp'],
  ] as const)(
    'starts on %s when configured alone, then uses %s after a definite refusal',
    async (first, second) => {
      const row = delivery();
      const h = setup(row);
      h.emailTransports.mockReturnValue([first]);
      h.sendEmail.mockResolvedValueOnce(first === 'resend' ? resendRefused : refused);
      await h.kick();
      expect(row.transport).toBeNull();
      h.emailTransports.mockReturnValue([second]);
      h.setClock(Date.parse(row.nextAttemptAt));
      await h.kick();
      expect(row.state).toBe('sent');
      expect(h.sendEmail.mock.calls.map(call => call[0])).toEqual([first, second]);
    }
  );

  it('uses Resend immediately after a late SMTP envelope refusal with a 550', async () => {
    const row = delivery();
    const h = setup(row);
    h.sendEmail.mockResolvedValueOnce({ ...refused, retryable: false });
    await h.kick();
    expect(row.state).toBe('sent');
    expect(h.sendEmail.mock.calls.map(call => call[0])).toEqual(['smtp', 'resend']);
  });

  it('pins Web Push before sending and handles each subscription independently', async () => {
    const a = delivery({ id: 'a', channel: 'push', pushSubscriptionId: 'a' });
    const b = delivery({ id: 'b', channel: 'push', pushSubscriptionId: 'b' });
    const h = setup(a, b);
    h.sendPush
      .mockImplementationOnce(() => {
        expect(a.transport).toBe('webpush');
        return Promise.resolve({ ok: true, transport: 'webpush' });
      })
      .mockResolvedValueOnce(deliveryFailure('push_unknown', true));
    await h.kick();
    expect(a.state).toBe('sent');
    expect(b).toMatchObject({
      transport: 'webpush',
      state: 'failed',
      lastErrorCode: 'acceptance_unknown',
    });
  });
});
