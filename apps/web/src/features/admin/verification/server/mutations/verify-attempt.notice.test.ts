import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { approve, ctx, hoisted, row } from './__tests__/verify-attempt.test-support';
import { verifyCashAttemptCore } from './verify-attempt';

describe('verifyCashAttemptCore notice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.updates.length = 0;
    hoisted.decidedRows.mockResolvedValue([{ id: 'att-1' }]);
    hoisted.selectRows.mockResolvedValue(row('pending'));
    hoisted.transports.mockReturnValue(['resend']);
    hoisted.authorize.mockImplementation((_tx, { id }) =>
      Promise.resolve({ id, leaseToken: 'lease', authorizedAt: new Date().toISOString() })
    );
  });

  it.each(['reject'] as const)(
    'sends the %s notice once, after the decision transaction has ended',
    async decision => {
      const seenInTransaction: boolean[] = [];
      hoisted.notify.mockImplementation(async () => {
        seenInTransaction.push(hoisted.inTransaction);
        return { success: true };
      });

      const result = await verifyCashAttemptCore(ctx, { ...approve, decision, note: 'n' });

      expect(result).toMatchObject({ success: true });
      expect(hoisted.notify).toHaveBeenCalledTimes(1);
      expect(hoisted.notify.mock.calls[0][0]).toBe('agent-1');
      expect(seenInTransaction).toEqual([false]);
    }
  );

  it('reports a pending notice when the notifier returns a failure after commit', async () => {
    const failure = { success: false };
    hoisted.notify.mockResolvedValue(failure);
    using consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await verifyCashAttemptCore(ctx, {
      ...approve,
      decision: 'reject',
      note: 'n',
    });

    expect(result).toMatchObject({ success: true, status: 'rejected', notice: 'pending' });
    expect(hoisted.updates[0]?.values.status).toBe('rejected');
    expect(hoisted.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'VERIFY_PAYMENT_REJECT', entityId: 'att-1' })
    );
    expect(hoisted.rollback).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      'Payment verification notice not sent',
      expect.objectContaining({ cause: { name: 'Error' } })
    );
  });

  it('keeps the stored decision and excludes notifier text from console calls', async () => {
    const privateFields = [
      'agent-private@example.test',
      'Synthetic Person',
      'private payment note',
    ];
    hoisted.notify.mockRejectedValue(new Error(privateFields.join(' ')));
    using consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    using consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    using consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    using consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => {});
    using consoleDebug = vi.spyOn(console, 'debug').mockImplementation(() => {});

    const result = await verifyCashAttemptCore(ctx, {
      ...approve,
      decision: 'reject',
      note: 'n',
    });

    expect(result).toMatchObject({ success: true, status: 'rejected', notice: 'pending' });
    const calls = [consoleError, consoleWarn, consoleLog, consoleInfo, consoleDebug].flatMap(
      output => output.mock.calls
    );
    const logged = inspect(calls, { depth: null });
    for (const field of privateFields) expect(logged).not.toContain(field);
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      'Payment verification notice not sent',
      expect.objectContaining({ cause: { name: 'Error' } })
    );
  });

  it('sends no notice when the decision transaction fails', async () => {
    hoisted.decidedRows.mockRejectedValue(new Error('write failed'));

    await expect(
      verifyCashAttemptCore(ctx, {
        ...approve,
        decision: 'needs_info',
        key: crypto.randomUUID(),
        note: 'n',
      })
    ).rejects.toThrow('write failed');
    expect(hoisted.notify).not.toHaveBeenCalled();
  });

  it('writes needs-info in the transaction and schedules email only after commit', async () => {
    const effects: boolean[] = [];
    hoisted.inbox.mockImplementation((_tx, { id }) => {
      effects.push(hoisted.inTransaction);
      return Promise.resolve(id);
    });
    hoisted.schedule.mockImplementation(() => {
      effects.push(hoisted.inTransaction);
    });
    await verifyCashAttemptCore(ctx, {
      ...approve,
      decision: 'needs_info',
      key: crypto.randomUUID(),
      note: 'n',
    });
    expect(effects).toEqual([true, false]);
    expect(hoisted.notify).not.toHaveBeenCalled();
  });

  it('records an unparseable lease timestamp as unconfirmed without calling the provider', async () => {
    hoisted.inbox.mockImplementationOnce((_tx, { id }) => Promise.resolve(id));
    hoisted.authorize.mockImplementationOnce((_tx, { id }) =>
      Promise.resolve({ id, leaseToken: 'lease', authorizedAt: 'invalid timestamp' })
    );
    await verifyCashAttemptCore(ctx, {
      ...approve,
      decision: 'needs_info',
      key: crypto.randomUUID(),
      note: 'proof',
    });
    const { id } = hoisted.reserve.mock.calls[0][1];
    await hoisted.schedule.mock.calls[0][0]();
    expect(hoisted.finish).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      id,
      { state: 'unconfirmed', causeCode: 'finish_missing' },
      undefined
    );
    expect(hoisted.send).not.toHaveBeenCalled();
  });

  it('records only the error class and nested database code when the mailbox read fails', async () => {
    using log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const outcome = await verifyCashAttemptCore(ctx, {
      ...approve,
      decision: 'needs_info',
      key: crypto.randomUUID(),
      note: 'sensitive',
    });
    expect(outcome).toMatchObject({ success: true, status: 'needs_info' });
    expect(hoisted.rollback).not.toHaveBeenCalled();
    hoisted.selectRows.mockRejectedValueOnce({
      name: 'DrizzleQueryError',
      message: 'sensitive',
      cause: { code: '42501', detail: 'agent@example.test' },
    });
    await hoisted.schedule.mock.calls[0][0]();
    expect(hoisted.send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith('Payment email failed', {
      reason: 'preparation_failed',
      cause: { name: 'DrizzleQueryError', code: '42501' },
    });
  });

  it.each(['schedule_error', 'delivery_error', 'delivery_refused'])(
    'logs %s without rolling back or leaking the note',
    async reason => {
      using log = vi.spyOn(console, 'error').mockImplementation(() => {});
      hoisted.inbox.mockImplementation((_tx, { id }) => Promise.resolve(id));
      hoisted.schedule.mockImplementation(() => {
        if (reason === 'schedule_error') throw new Error('sensitive');
      });
      hoisted.send.mockImplementation(() => {
        if (reason === 'delivery_error') return Promise.reject(new Error('sensitive'));
        return Promise.resolve({ ok: false, code: 'resend_rejected', retryable: false });
      });
      const outcome = await verifyCashAttemptCore(ctx, {
        ...approve,
        decision: 'needs_info',
        key: crypto.randomUUID(),
        note: 'sensitive',
      });
      expect(outcome).toMatchObject({ success: true, status: 'needs_info' });
      if (reason !== 'schedule_error') {
        await hoisted.schedule.mock.calls[0][0]();
        expect(hoisted.send).toHaveBeenCalledWith(
          'resend',
          'agent@example.test',
          expect.objectContaining({ subject: expect.any(String) }),
          { idempotencyKey: expect.any(String), timeoutMs: expect.any(Number) }
        );
      }
      if (reason === 'delivery_refused') {
        expect(hoisted.finish).toHaveBeenCalledWith(
          expect.anything(),
          expect.any(String),
          { state: 'failed', causeCode: 'provider_refused' },
          'lease'
        );
        expect(log).not.toHaveBeenCalled();
      } else {
        expect(log).toHaveBeenCalledExactlyOnceWith('Payment email failed', {
          reason,
          cause: { name: 'Error' },
        });
      }
      expect(hoisted.rollback).not.toHaveBeenCalled();
    }
  );
});
