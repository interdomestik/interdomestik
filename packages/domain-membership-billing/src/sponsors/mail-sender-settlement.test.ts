import { expect, it, vi } from 'vitest';
import {
  deps,
  fake,
  getAuthority,
  lease,
  now,
  seedActivation,
  seedMail,
} from './mail-sender.test-support';
import { runSponsorMailOutbox } from './mail-sender';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';

const run = (d = deps()) => runSponsorMailOutbox(getAuthority(), d, { now, limit: 1 });

it('keeps the account address stable through the dispatch marker commit', async () => {
  seedMail();
  const select = fake.answerSelect;
  const write = fake.answerWrite;
  const original = 'current@example.test';
  const replacement = 'replacement@example.test';
  let stored = original;
  let locked = false;
  let mailboxAtMarker: string | undefined;
  let mailboxAtProvider: string | undefined;
  const reads: Array<{ lock?: string; filters: unknown[] }> = [];
  fake.answerSelect = (columns, filters, lock) => {
    if (!columns?.email) return select?.(columns, filters);
    reads.push({ lock, filters });
    locked = lock === 'share';
    return [{ email: stored }];
  };
  fake.answerWrite = values => {
    if (values.state === 'dispatching') {
      // Model a second session trying to change the mailbox after the final read.
      if (locked)
        fake.afterCommit = () => {
          stored = replacement;
        };
      else stored = replacement;
      mailboxAtMarker = stored;
    }
    return write?.(values) ?? [];
  };
  const d = deps();
  vi.mocked(d.sendMail).mockImplementation(() => {
    mailboxAtProvider = stored;
    return Promise.resolve({ ok: true, transport: 'smtp' });
  });
  expect(await run(d)).toEqual({ claimed: 1, outcomes: { sent: 1 } });
  expect(mailboxAtMarker).toBe(original);
  expect(mailboxAtProvider).toBe(replacement);
  expect(reads).toEqual([
    { lock: undefined, filters: ['tenant-1', 'u1'] },
    { lock: 'share', filters: ['tenant-1', 'u1'] },
  ]);
  expect(d.sendMail).toHaveBeenCalledExactlyOnceWith(
    original,
    expect.anything(),
    expect.anything()
  );
});

it('refuses a mailbox change committed before authorization', async () => {
  seedMail();
  const select = fake.answerSelect;
  let reads = 0;
  fake.answerSelect = (columns, filters, lock) => {
    if (!columns?.email) return select?.(columns, filters, lock);
    reads += 1;
    return [{ email: reads === 1 ? 'current@example.test' : 'replacement@example.test' }];
  };
  const d = deps();

  expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
  expect(fake.writes.at(-1)).toMatchObject({
    state: 'skipped',
    lastErrorCode: 'recipient_changed',
  });
  expect(d.sendMail).not.toHaveBeenCalled();
});

it.each([true, false])(
  'records a definite refusal for a rewritten stored address (bound: %s)',
  async bound => {
    const email = 'staff:current@example.test';
    seedMail({
      account: { email },
      entry: { userId: bound ? 'u1' : null, emailHmac: 'fixture', emailNormalized: email },
    });
    const d = deps();

    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(fake.writes.at(-1)).toMatchObject({
      state: 'skipped',
      leaseUntil: null,
      lastErrorCode: 'recipient_missing',
    });
    expect(d.sendMail).not.toHaveBeenCalled();
    expect(d.sendActivation).not.toHaveBeenCalled();
  }
);

it('counts attempted work exhausted before leasing as a failed outcome', async () => {
  seedMail();
  const row = { id: lease.id, kind: 'opt_out_confirmation' };
  fake.answerWrite = values => (values.state === 'failed' ? [row] : []);

  const d = deps();
  expect(await run(d)).toEqual({ claimed: 0, outcomes: { failed: 1 } });
  expect(d.sendMail).not.toHaveBeenCalled();
  expect(d.sendActivation).not.toHaveBeenCalled();
});

it.each(['alex@', '@example.test', 'alex@.'])(
  'skips incomplete stored account address %s without a marker or provider call',
  async email => {
    seedMail({ account: { email } });
    const d = deps();
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(fake.writes.at(-1)).toMatchObject({
      state: 'skipped',
      lastErrorCode: 'recipient_missing',
    });
    expect(fake.writes.some(write => write.state === 'dispatching')).toBe(false);
    expect(d.sendMail).not.toHaveBeenCalled();
    expect(d.sendActivation).not.toHaveBeenCalled();
  }
);

it.each(['sent', 'unconfirmed'] as const)(
  'counts the first claim as %s and the next as unstarted when batch authority expires',
  async outcome => {
    const authority = getAuthority();
    const { expiresAtMs } = readTenantAuthority(authority);
    vi.setSystemTime(expiresAtMs - 6000);
    seedMail({ second: true });
    const write = fake.answerWrite;
    fake.answerWrite = values => {
      if (values.state === 'sent') {
        vi.advanceTimersByTime(6000);
        if (outcome === 'unconfirmed') throw new Error('Synthetic lost finish response');
      }
      return write?.(values) ?? [];
    };
    const d = deps();
    await expect(runSponsorMailOutbox(authority, d, { now, limit: 2 })).resolves.toEqual({
      claimed: 2,
      outcomes: { [outcome]: 1, not_started: 1 },
    });
    expect(d.sendMail).toHaveBeenCalledOnce();
    expect(fake.writes.filter(values => values.state === 'dispatching')).toHaveLength(1);
    expect(fake.writes.filter(values => values.state === 'sent')).toHaveLength(1);
  }
);

it('reports a proven reset render failure as queued without entering dispatch', async () => {
  seedActivation(new Date(now.getTime() + 60_000));
  const d = deps();
  vi.mocked(d.sendActivation).mockResolvedValue({
    ok: false,
    code: 'render_failed',
    detail: 'render_failed',
    retryable: true,
  });
  expect(await run(d)).toEqual({ claimed: 1, outcomes: { queued: 1 } });
  expect(fake.writes.at(-1)).toMatchObject({ state: 'queued', lastErrorCode: 'render_failed' });
  expect(fake.writes.some(write => write.state === 'dispatching')).toBe(false);
  expect(d.sendMail).not.toHaveBeenCalled();
});

it('keeps an unresolved activation held while its cutoff is still in the future', async () => {
  seedActivation(new Date(now.getTime() + 60_000));
  const d = deps();
  vi.mocked(d.sendActivation).mockResolvedValue('held');
  expect(await run(d)).toEqual({ claimed: 1, outcomes: { unconfirmed: 1 } });
  expect(fake.writes.map(({ state }) => state)).toEqual(['failed', 'claimed']);
  expect(d.sendMail).not.toHaveBeenCalled();
});

it('finishes a held activation that closed before provider entry', async () => {
  seedActivation(new Date('2027-01-02T00:00:00.000Z'));
  const d = deps();
  vi.mocked(d.sendActivation).mockImplementation(({ sendBy }) => {
    vi.advanceTimersByTime(sendBy - performance.now());
    return Promise.resolve('held');
  });

  expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
  expect(fake.writes.at(-1)).toMatchObject({
    state: 'skipped',
    leaseUntil: null,
    lastErrorCode: 'expired',
  });
  expect(d.sendActivation).toHaveBeenCalledOnce();
  expect(d.sendMail).not.toHaveBeenCalled();
  expect(fake.writes.some(values => values.state === 'dispatching')).toBe(false);
});

it('reads back a held activation when the finish response is lost', async () => {
  seedActivation(new Date('2027-01-02T00:00:00.000Z'));
  const select = fake.answerSelect;
  const write = fake.answerWrite;
  const terminal = { state: 'skipped', leaseUntil: null };
  const read = vi.fn(() => [terminal]);
  fake.answerSelect = (columns, filters, lock) =>
    columns?.state ? read() : select?.(columns, filters, lock);
  fake.answerWrite = values => {
    if (values.state === 'skipped') throw new Error('Synthetic lost commit response');
    return write?.(values) ?? [];
  };
  const d = deps();
  vi.mocked(d.sendActivation).mockImplementation(({ sendBy }) => {
    vi.advanceTimersByTime(sendBy - performance.now());
    return Promise.resolve('held');
  });

  expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
  expect(read).toHaveBeenCalledOnce();
  expect(d.reportError).toHaveBeenCalledExactlyOnceWith('finish_write_failed');
  expect(d.sendMail).not.toHaveBeenCalled();
});
