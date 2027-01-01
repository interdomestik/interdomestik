import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it, vi } from 'vitest';
import {
  accepted,
  deps,
  fake,
  getAuthority,
  lease,
  mail,
  now,
  refused,
  seedMail,
  sqlQueries,
  sqlValue,
} from './mail-sender.test-support';
import { claimDueMail, finishMail } from './mail-outbox';
import { runSponsorMailOutbox, sponsorMailInput, sponsorMailOutcome } from './mail-sender';
import { optOutToken } from './roster-crypto';

const run = (d = deps(), limit = 1) => runSponsorMailOutbox(getAuthority(), d, { now, limit });

describe('mail lease and completion', () => {
  it('claims queued due and expired leases with SKIP LOCKED and one batched increment', async () => {
    const leases = [lease, { ...lease, id: 'm2' }];
    seedMail({ second: true });
    const write = fake.answerWrite;
    fake.answerWrite = values =>
      values.state === 'claimed' ? [...leases].reverse() : (write?.(values) ?? []);
    expect(await claimDueMail(getAuthority(), 2)).toEqual(leases);
    expect(fake.locks).toEqual([['update', { skipLocked: true }]]);
    expect(fake.writes).toHaveLength(2);
    expect(fake.writes[0]).toMatchObject({ state: 'failed', lastErrorCode: 'lease_expired' });
    expect(fake.writes[1]).toMatchObject({ state: 'claimed' });
    expect(sqlValue(fake.writes[1].leaseUntil).sql).toContain(
      "clock_timestamp() + interval '10 minutes'"
    );
    expect(sqlValue(fake.writes[1].attempts).sql).toContain('"attempts" + 1');
    const [, select, , update] = sqlQueries();
    expect(select?.sql).toContain('"next_attempt_at" <= clock_timestamp()');
    expect(select?.sql).toContain('"lease_until" <= clock_timestamp()');
    expect(select?.params).toEqual(expect.arrayContaining(['tenant-1', 'queued', 'claimed']));
    expect(update?.params).toEqual(expect.arrayContaining(['tenant-1', 'm1', 'm2']));
    expect(await claimDueMail(getAuthority(), 0)).toEqual([]);
  });

  it('fences both the completion read and write by tenant, id, dispatch state and exact lease', async () => {
    fake.rows.push([{ attempts: 2 }]);
    expect(await finishMail(getAuthority(), lease, 'dispatching', { state: 'sent' })).toBe('sent');
    for (const query of sqlQueries())
      expect(query.params).toEqual(['tenant-1', 'm1', 'dispatching', lease.leaseUntil]);
    expect(sqlQueries()[1].sql).toContain('"lease_until" > clock_timestamp()');
    expect(fake.writes[0]).toMatchObject({ state: 'sent', leaseUntil: null });
    expect(sqlValue(fake.writes[0].terminalAt).sql).toBe('clock_timestamp()');
    fake.writes = [];
    expect(await finishMail(getAuthority(), lease, 'dispatching', { state: 'sent' })).toBe(
      'lease_lost'
    );
    expect(fake.writes).toEqual([]);
  });

  it.each([true, false])('refunds only under the exact live claim (matched: %s)', async matched => {
    const row = { id: lease.id, kind: 'activation', rosterEntryId: 'e1' };
    seedMail({ row });
    const select = fake.answerSelect;
    const write = fake.answerWrite;
    fake.answerSelect = (columns, params) =>
      columns?.admitted ? [{ row, admitted: false }] : select?.(columns, params);
    fake.answerWrite = values =>
      values.state === 'queued' && !matched ? [] : (write?.(values) ?? []);

    const d = deps();
    const outcome = matched ? 'deferred' : 'lease_lost';
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { [outcome]: 1 } });
    const deferred = fake.writes.at(-1);
    expect(deferred).toMatchObject({ state: 'queued', leaseUntil: null });
    expect(sqlValue(deferred?.attempts).sql).toMatch(/greatest\(0, [\w".]*"attempts" - 1\)/u);
    const where = sqlQueries().at(-1);
    expect(where?.params).toEqual(['tenant-1', 'm1', 'claimed', lease.leaseUntil]);
    expect(where?.sql).toContain('"lease_until" > clock_timestamp()');
    expect(d.sendActivation).not.toHaveBeenCalled();
    expect(d.sendMail).not.toHaveBeenCalled();
  });
});

describe('mail delivery', () => {
  it('passes controller, dates and derived opt-out URL using the tenant origin', () => {
    const d = deps();
    expect(sponsorMailInput(mail(), d)).toMatchObject({
      entityName: 'Controller',
      startDate: now.toISOString(),
      termEnd: '2027-12-31T12:00:00.000Z',
      optOutUrl: `https://tenant.example/en/sponsor/opt-out/${optOutToken(d.secret, 'e1')}`,
      loginUrl: 'https://tenant.example/en/login',
    });
  });
  it('names the last covered day in the notice before the end', () => {
    const notice = mail({ kind: 'renewal_notice', end: new Date('2028-03-31T22:00:00Z') });
    expect(sponsorMailInput(notice, deps())).toMatchObject({
      kind: 'renewal_notice',
      termEnd: '2028-03-31T12:00:00.000Z',
    });
  });

  it.each([
    ['', '/en/pricing'],
    ['/', '/en/pricing'],
    ['///', '/en/pricing'],
    ['https://tenant.example', 'https://tenant.example/en/pricing'],
    ['https://tenant.example///', 'https://tenant.example/en/pricing'],
    ['https://tenant.example/a//b/', 'https://tenant.example/a//b/en/pricing'],
    ['https://tenant.example/\n', 'https://tenant.example/\n/en/pricing'],
    ['https://tenant.example' + '/'.repeat(50_000), 'https://tenant.example/en/pricing'],
  ])('preserves URL content while removing trailing slashes: %s', (appUrl, offerUrl) => {
    expect(sponsorMailInput(mail({ kind: 'membership_end_offer' }), { ...deps(), appUrl })).toEqual(
      expect.objectContaining({ offerUrl })
    );
  });

  it('keeps activation on the auth helper and holds uncertain receipts', () => {
    expect(() => sponsorMailInput(mail({ kind: 'activation' }), deps())).toThrow(
      'activation_requires_auth_helper'
    );
    expect(sponsorMailOutcome(accepted, 'expired')).toEqual({ state: 'sent' });
    expect(sponsorMailOutcome('unsent', 'expired')).toEqual({
      state: 'skipped',
      reason: 'expired',
    });
    expect(sponsorMailOutcome('held', 'expired')).toEqual({ state: 'unconfirmed' });
  });

  it('never sends erased work and drops private details from uncertain outcomes', async () => {
    seedMail({ account: null });
    const d = deps();
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(fake.writes.at(-1)).toMatchObject({ lastErrorCode: 'recipient_missing' });
    expect(d.sendMail).not.toHaveBeenCalled();
    seedMail();
    const privateDetail = 'private@example.test token=secret';
    vi.mocked(d.sendMail)
      .mockResolvedValueOnce({
        ok: false,
        code: 'resend_unknown',
        detail: privateDetail,
        retryable: true,
      })
      .mockRejectedValueOnce(new Error(privateDetail));
    for (const _ of [0, 1]) {
      expect(await run(d)).toEqual({ claimed: 1, outcomes: { unconfirmed: 1 } });
      expect(fake.writes.at(-1)).toMatchObject({ lastErrorCode: 'acceptance_unknown' });
    }
    expect(
      fake.writes.flatMap(write => Object.values(write).filter(value => typeof value === 'string'))
    ).not.toContain(privateDetail);
    expect(d.reportError).toHaveBeenCalledWith('send_failed');
  });

  it.each([
    ['intent', 'mk'],
    ['entry', 'sq'],
    ['missing_user', null],
  ] as const)(
    'resolves %s targets, commits before send and processes sequentially',
    async (target, locale) => {
      const isIntent = target === 'intent';
      const d = deps();
      seedMail({
        second: true,
        locale: target === 'intent' ? 'mk' : undefined,
        account: locale ? { email: 'current@example.test' } : null,
        row: isIntent
          ? {
              kind: 'membership_end_offer',
              rosterEntryId: null,
              handoverIntentId: 'i1',
              userId: 'u1',
            }
          : {},
        intent: isIntent ? { id: 'i1' } : null,
      });
      d.sendMail = vi.fn(() => {
        expect(fake.inTransaction).toBe(false);
        expect(fake.writes.at(-1)).toMatchObject({ state: 'dispatching' });
        return Promise.resolve(accepted);
      });
      expect(await run(d, 2)).toEqual({
        claimed: 2,
        outcomes: { [locale ? 'sent' : 'skipped']: 1, lease_lost: 1 },
      });
      expect(d.sendMail).toHaveBeenCalledTimes(locale ? 1 : 0);
      if (locale)
        expect(d.sendMail).toHaveBeenCalledWith(
          'current@example.test',
          expect.objectContaining({ html: expect.stringContaining(`<html lang="${locale}">`) }),
          expect.objectContaining({ id: lease.id, canSend: expect.any(Function) })
        );
      expect(
        sqlQueries().some(query => query.params.includes('u1') && query.params.includes('tenant-1'))
      ).toBe(true);
    }
  );
});

it.each(['sponsor_notice', 'activation'] as const)(
  'settles %s suppression without retry or failure audit',
  async kind => {
    const outcome = sponsorMailOutcome(
      { ok: false, code: 'email_suppressed', detail: kind, retryable: false },
      'expired'
    );
    expect(outcome).toEqual({ state: 'skipped', reason: 'email_suppressed' });
    fake.rows = [[{ id: lease.id, attempts: 1, kind }]];
    expect(await finishMail(getAuthority(), lease, 'dispatching', outcome)).toBe('skipped');
    expect(fake.writes).toContainEqual(
      expect.objectContaining({ state: 'skipped', leaseUntil: null })
    );
    expect(sqlValue(fake.writes.at(-1)?.terminalAt).sql).toBe('clock_timestamp()');
  }
);

it('holds a seventh send exception with no retry because acceptance is unknown', async () => {
  seedMail({ row: { kind: 'renewal_notice', attempts: 7 } });
  const d = deps();
  vi.mocked(d.sendMail).mockRejectedValueOnce(new Error('transport interrupted'));

  expect(await run(d)).toEqual({ claimed: 1, outcomes: { unconfirmed: 1 } });
  const held = fake.writes.at(-1);
  expect(held).toMatchObject({
    state: 'unconfirmed',
    leaseUntil: null,
    lastErrorCode: 'acceptance_unknown',
  });
  expect(held?.nextAttemptAt).toBeUndefined();
  expect(sqlValue(held?.terminalAt).sql).toBe('clock_timestamp()');
  expect(d.reportError).toHaveBeenCalledExactlyOnceWith('send_failed');
  expect(d.sendMail).toHaveBeenCalledOnce();
});

it.each(['facts_unavailable', 'lease_lost'] as const)(
  'requeues a proven seventh refusal before an eighth claim with %s',
  async eighthOutcome => {
    seedMail({ row: { kind: 'renewal_notice', attempts: 7 } });
    const d = deps();
    vi.mocked(d.sendMail).mockResolvedValueOnce(refused);
    expect(await run(d)).toEqual({ claimed: 1, outcomes: { queued: 1 } });
    const queued = fake.writes.at(-1);
    expect(queued).toMatchObject({
      state: 'queued',
      leaseUntil: null,
      terminalAt: null,
      lastErrorCode: 'smtp_pre_acceptance',
    });
    expect(sqlValue(queued?.nextAttemptAt)).toMatchObject({
      sql: "clock_timestamp() + $1 * interval '1 minute'",
      params: [960],
    });

    const retryAt = new Date(now.getTime() + 960 * 60_000);
    vi.setSystemTime(retryAt);
    fake.writes = [];
    const claimedLease = { ...lease, leaseUntil: new Date(+retryAt + 600_000).toISOString() };
    seedMail({ row: { kind: 'renewal_notice', attempts: 8 }, entry: null, claimedLease });
    const read = fake.answerSelect;
    if (eighthOutcome === 'lease_lost') {
      fake.answerSelect = (columns, params) => (columns ? read?.(columns, params) : []);
    }
    const outcome = eighthOutcome === 'facts_unavailable' ? 'failed' : 'lease_lost';
    const authority = mintTestTenantAuthority('tenant-1');
    expect(await runSponsorMailOutbox(authority, d, { now: retryAt, limit: 1 })).toEqual({
      claimed: 1,
      outcomes: { [outcome]: 1 },
    });
    const [, claim, finish] = fake.writes;
    expect(claim).toMatchObject({ state: 'claimed' });
    if (eighthOutcome === 'facts_unavailable') {
      expect(finish).toMatchObject({
        state: 'failed',
        leaseUntil: null,
        lastErrorCode: eighthOutcome,
      });
      expect(finish?.nextAttemptAt).toBeUndefined();
      expect(sqlValue(finish?.terminalAt).sql).toBe('clock_timestamp()');
      expect(d.reportError).toHaveBeenCalledExactlyOnceWith('prepare_failed');
    } else {
      expect(fake.writes).toHaveLength(2);
      expect(d.reportError).not.toHaveBeenCalled();
    }
    expect(d.sendMail).toHaveBeenCalledOnce();
  }
);
