import { randomUUID } from 'node:crypto';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, expect, it, vi } from 'vitest';
import { approve, contextFor, ctx, hoisted, row } from './__tests__/verify-attempt.test-support';
import { verifyCashSchema } from '../schemas';
import { verifyCashAttemptCore } from './verify-attempt';

const info = () => ({
  ...approve,
  decision: 'needs_info' as const,
  key: randomUUID(),
  note: 'proof',
});
const reject = { ...approve, decision: 'reject' as const, note: 'proof' };
const submit = (input = info()) => verifyCashAttemptCore(ctx, input);
const task = (index = 0) => hoisted.schedule.mock.calls[index][0]() as Promise<void>;
const accepted = { ok: true, transport: 'resend' };

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.readLocale.mockResolvedValue('sq');
  hoisted.selectRows.mockResolvedValue(row('pending'));
  hoisted.findReceipt.mockResolvedValue([]);
  hoisted.decidedRows.mockResolvedValue([{ id: 'att-1' }]);
  hoisted.inbox.mockImplementation((_tx, { id }) => Promise.resolve(id));
  hoisted.notify.mockResolvedValue({ success: true });
  hoisted.transports.mockReturnValue(['resend', 'smtp']);
  hoisted.send.mockResolvedValue(accepted);
  hoisted.authorize.mockImplementation((_tx, { id }) =>
    Promise.resolve({ id, leaseToken: 'lease', authorizedAt: new Date().toISOString() })
  );
});

it('reserves under the receipt transaction, then reads that outcome on an exact replay', async () => {
  const input = info();
  const reservations: boolean[] = [];
  hoisted.reserve.mockImplementationOnce((_tx, reservation) => {
    reservations.push(hoisted.inTransaction);
    return Promise.resolve({ inserted: true, reservation });
  });
  await submit(input);
  expect(reservations).toEqual([true]);
  const identity = hoisted.reserve.mock.calls[0][1];
  expect(identity).toMatchObject({ kind: 'cash_needs_info', channel: 'email' });
  const receipt = hoisted.insertValues.mock.calls[0][0];
  hoisted.findReceipt.mockResolvedValueOnce([receipt]);
  hoisted.readOutcome.mockResolvedValueOnce({ ...identity, state: 'reserved' });
  await expect(submit(input)).resolves.toMatchObject({ replay: true });
  expect(hoisted.readOutcome).toHaveBeenCalledWith(expect.anything(), identity.id);
  expect(hoisted.schedule).toHaveBeenCalledTimes(1);
  expect(hoisted.send).not.toHaveBeenCalled();
  await task();
  expect(hoisted.send).toHaveBeenCalledTimes(1);
});

it('reads the original rejection row on replay without writing the notice again', async () => {
  await verifyCashAttemptCore(ctx, reject);
  const { id } = hoisted.reserve.mock.calls[0][1];
  hoisted.readOutcome.mockResolvedValueOnce({ id, state: 'reserved' });
  hoisted.selectRows.mockResolvedValue(row('rejected'));
  await expect(verifyCashAttemptCore(ctx, reject)).resolves.toMatchObject({
    message: 'Already rejected',
  });
  expect(hoisted.readOutcome).toHaveBeenCalledWith(expect.anything(), id);
  expect(hoisted.notify).toHaveBeenCalledTimes(1);
  expect(hoisted.schedule).toHaveBeenCalledTimes(1);
});

it('rolls back a decision when reservation fails and never schedules its mail', async () => {
  const fault = new Error('reservation write failed');
  hoisted.reserve.mockRejectedValueOnce(fault);
  await expect(submit()).rejects.toThrow(fault);
  expect(hoisted.rollback).toHaveBeenCalledWith(fault);
  expect(hoisted.schedule).not.toHaveBeenCalled();
  expect(hoisted.send).not.toHaveBeenCalled();
});

it('records a refused schedule and registers no provider call', async () => {
  using log = vi.spyOn(console, 'error').mockImplementation(() => {});
  hoisted.schedule.mockImplementationOnce(() => {
    throw new Error('after refused');
  });
  await expect(submit()).resolves.toMatchObject({ status: 'needs_info' });
  expect(hoisted.finish).toHaveBeenCalledWith(
    expect.anything(),
    expect.any(String),
    { state: 'failed', causeCode: 'schedule_failed' },
    undefined
  );
  expect(hoisted.send).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalled();
});

it('records recipient ineligibility after assignment changes', async () => {
  await submit();
  hoisted.selectRows.mockResolvedValueOnce([]);
  await task();
  expect(hoisted.finish).toHaveBeenCalledWith(
    expect.anything(),
    expect.any(String),
    { state: 'skipped', causeCode: 'recipient_ineligible' },
    undefined
  );
  expect(hoisted.send).not.toHaveBeenCalled();
});

it.each([
  ['smtp_pre_acceptance', 'failed', 'provider_refused'],
  ['email_unconfigured', 'failed', 'transport_unavailable'],
  ['timeout', 'unconfirmed', 'acceptance_unknown'],
] as const)(
  'commits the lease before %s and holds repeated tasks',
  async (code, state, causeCode) => {
    await submit();
    hoisted.send.mockImplementationOnce(() => {
      expect(hoisted.inTransaction).toBe(false);
      return Promise.resolve({ ok: false, code, retryable: true });
    });
    const { id } = hoisted.reserve.mock.calls[0][1];
    await task();
    expect(hoisted.finish).toHaveBeenCalledWith(
      expect.anything(),
      id,
      { state, causeCode },
      'lease'
    );
    hoisted.authorize.mockResolvedValueOnce(undefined);
    hoisted.readOutcome.mockResolvedValueOnce({ state, causeCode });
    await task();
    expect(hoisted.send).toHaveBeenCalledTimes(1);
    expect(hoisted.authorize).toHaveBeenCalledBefore(hoisted.send);
  }
);

it('reads a lost finish by id and never retries the provider', async () => {
  using log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await submit();
  const { id } = hoisted.reserve.mock.calls[0][1];
  hoisted.finish.mockRejectedValueOnce(new Error('lost commit answer'));
  hoisted.readOutcome.mockResolvedValueOnce({ state: 'sent', causeCode: null });
  await task();
  expect(hoisted.readOutcome).toHaveBeenCalledWith(expect.anything(), id);
  expect(hoisted.send).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledTimes(1);
});

it('reports a failed read-back once without disclosing recipient details', async () => {
  using log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await submit();
  const { id } = hoisted.reserve.mock.calls[0][1];
  hoisted.finish.mockRejectedValueOnce(new Error('finish answer lost'));
  hoisted.readOutcome.mockRejectedValueOnce(
    Object.assign(new Error('Test Person <private@example.test>'), {
      name: 'TestPerson',
      code: 'PERSON_ID_1234',
    })
  );
  await task();
  expect(hoisted.readOutcome).toHaveBeenCalledExactlyOnceWith(expect.anything(), id);
  expect(log.mock.calls).toEqual([['Payment email failed', { reason: 'finish_read_error' }]]);
});

it.each(['sent', 'dispatching'] as const)(
  'leaves a %s outcome alone after a refused lease',
  async state => {
    await submit();
    hoisted.authorize.mockResolvedValueOnce(undefined);
    hoisted.readOutcome.mockResolvedValueOnce({ state });
    await task();
    const [tx, reservation] = hoisted.authorize.mock.calls[0];
    expect(hoisted.readOutcome).toHaveBeenCalledExactlyOnceWith(tx, reservation.id);
    expect(hoisted.send).not.toHaveBeenCalled();
    expect(hoisted.finish).not.toHaveBeenCalled();
  }
);

it.each([
  ['sq', 'mk', 'Përditësim'],
  ['mk', 'sq', 'Ажурирање'],
] as const)(
  'renders both real templates in saved %s with page %s',
  async (saved, page, rejection) => {
    hoisted.readLocale.mockResolvedValue(saved);
    const context = {
      ...ctx,
      requestHeaders: new Headers({ 'accept-language': page, 'x-next-intl-locale': page }),
    };
    await verifyCashAttemptCore(context, info());
    await verifyCashAttemptCore(context, reject);
    await task();
    await task(1);
    const { paymentCopy } = await import('@/lib/notifications/payment-notice');
    expect(hoisted.send.mock.calls[0][2].subject).toBe(paymentCopy[saved].title);
    expect(hoisted.send.mock.calls[1][2].subject).toContain(rejection);
    expect(hoisted.send.mock.calls[1][2].html).toContain(`lang="${saved}"`);
  }
);

it('records a failed locale read and never calls the provider', async () => {
  using log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await submit();
  hoisted.readLocale.mockRejectedValueOnce(new Error('locale unavailable'));
  await task();
  expect(hoisted.finish).toHaveBeenCalledWith(
    expect.anything(),
    expect.any(String),
    { state: 'failed', causeCode: 'locale_unavailable' },
    undefined
  );
  expect(hoisted.send).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalled();
});

it('records failed inbox preparation and suppresses rejection mail', async () => {
  using log = vi.spyOn(console, 'error').mockImplementation(() => {});
  hoisted.notify.mockResolvedValueOnce({ success: false });
  await expect(verifyCashAttemptCore(ctx, reject)).resolves.toMatchObject({ notice: 'pending' });
  const { id } = hoisted.reserve.mock.calls[0][1];
  expect(hoisted.finish).toHaveBeenCalledWith(
    expect.anything(),
    id,
    { state: 'failed', causeCode: 'preparation_failed' },
    undefined
  );
  expect(hoisted.schedule).not.toHaveBeenCalled();
  expect(hoisted.send).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalled();
});

it('reserves and schedules neither cash mail when automated mail is switched off', async () => {
  hoisted.automated.mockReturnValueOnce(true).mockReturnValueOnce(true);
  await submit();
  await verifyCashAttemptCore(ctx, reject);
  expect(hoisted.reserve).not.toHaveBeenCalled();
  expect(hoisted.schedule).not.toHaveBeenCalled();
  expect(hoisted.notify).toHaveBeenCalledWith('agent-1', '', expect.anything(), {
    authority: ctx.authority,
    inboxOnly: true,
  });
});

it('keeps separate decisions independent when one task is refused', async () => {
  using log = vi.spyOn(console, 'error').mockImplementation(() => {});
  hoisted.schedule.mockImplementationOnce(() => {
    throw new Error('after refused');
  });
  await submit();
  const second = row('pending');
  second[0].attempt.id = 'att-2';
  second[0].lead.agentId = 'agent-2';
  second[0].email = 'second@example.test';
  hoisted.selectRows.mockResolvedValue(second);
  await submit({ ...info(), attemptId: 'att-2' });
  const [first, next] = hoisted.reserve.mock.calls.map(call => call[1]);
  expect(first.id).not.toBe(next.id);
  await task(1);
  expect(hoisted.send).toHaveBeenCalledExactlyOnceWith(
    'resend',
    'second@example.test',
    expect.anything(),
    expect.objectContaining({ idempotencyKey: next.id })
  );
  expect(hoisted.finish.mock.calls.map(call => [call[1], call[2].state])).toEqual([
    [first.id, 'failed'],
    [next.id, 'sent'],
  ]);
  expect(log).toHaveBeenCalledTimes(1);
});

it('denies wrong branch, wrong tenant, wrong role and injected recipient before reservation', async () => {
  const input = info();
  await expect(
    verifyCashAttemptCore(contextFor('staff', 'elsewhere'), input)
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(verifyCashAttemptCore(contextFor('agent'), input)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  const authority = mintTestTenantAuthority('elsewhere', {
    purpose: 'session',
    userId: 'staff-1',
    role: 'tenant_admin',
  });
  await expect(verifyCashAttemptCore({ ...ctx, authority }, input)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  expect(verifyCashSchema.safeParse({ ...input, recipientId: 'other-agent' }).success).toBe(false);
  expect(hoisted.reserve).not.toHaveBeenCalled();
  expect(hoisted.schedule).not.toHaveBeenCalled();
});
