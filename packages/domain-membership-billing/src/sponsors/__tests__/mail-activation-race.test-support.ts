import { expect, vi } from 'vitest';
import { and, eq, sponsorRosterEntries, sql } from '@interdomestik/database';
import * as context from '@interdomestik/database/tenant-authority-context';
import {
  paymentPortTestScheduledAuthority,
  signal,
  type PaymentPortDatabase,
} from '../../../../database/test/exchange-rates.fixture';
import {
  insert,
  row,
  seedSponsorScope,
  uid,
  type Scope,
} from '../../../../database/test/sponsor-test-fixture';
import { addEntry, addTerm } from './sponsor-privacy.test-support';
import type { SponsorMailDeps } from '../mail-sender';
import { proveLocaleFailure } from './mail-locale-failure.test-support';

async function commitWithdrawal(
  withdrawal: { token: string; entry: string; scope: Scope },
  issuancePid: number,
  optOut: (token: string) => Promise<unknown>
) {
  const run = context.withTenantAuthority;
  const route = vi.spyOn(context, 'withTenantAuthority').mockImplementationOnce((authority, work) =>
    run(authority, async tx => {
      const [backend] = await tx
        .select({ pid: sql<number>`pg_backend_pid()` })
        .from(sponsorRosterEntries)
        .where(
          and(
            eq(sponsorRosterEntries.tenantId, withdrawal.scope.tenant),
            eq(sponsorRosterEntries.id, withdrawal.entry)
          )
        );
      expect(backend).toEqual({ pid: expect.any(Number) });
      expect(backend.pid).not.toBe(issuancePid);
      return await work(tx);
    })
  );
  try {
    const result = await optOut(withdrawal.token);
    expect(route).toHaveBeenCalledOnce();
    return result;
  } finally {
    route.mockRestore();
  }
}

export async function proveActivationRaces({ admin, peer }: PaymentPortDatabase) {
  const { entryStartIdempotencyKey } = await import('../../sponsor-coverage/entry-start');
  const { optOutByToken } = await import('../opt-out');
  const { optOutTokenHash } = await import('../roster-crypto');
  const { runSponsorMailOutbox } = await import('../mail-sender');
  const { claimDueMail } = await import('../mail-outbox');
  const [clock] = await admin<{ time: string }[]>`select clock_timestamp()::text as time`;
  const seededAt = Date.parse(clock.time);
  expect(seededAt).not.toBeNaN();
  const start = new Date(seededAt - 11 * 86_400_000).toISOString();
  const end = new Date(seededAt + 86_400_000).toISOString();
  const template = {
    to: 'unused@example.test',
    subject: 'Set your password',
    text: 'Set password',
    html: '<p>Set password</p>',
  };
  const deps = {
    locale: 'sq',
    appUrl: 'https://example.test',
    secret: 'synthetic-mail-fixture',
    supportEmail: 'support@example.test',
    formatDate: (date: Date) => date.toISOString(),
    hasCredential: () => Promise.resolve(false),
    sendMail: vi.fn<SponsorMailDeps['sendMail']>(() =>
      Promise.resolve({ ok: true, transport: 'smtp' })
    ),
    sendActivation: vi.fn<SponsorMailDeps['sendActivation']>(invite =>
      invite.deliver({
        ...template,
        to: invite.account.email,
        sendBy: invite.sendBy,
        canSend: () => true,
      })
    ),
    reportError: vi.fn(),
  } satisfies SponsorMailDeps;

  async function fixture() {
    const scope = await seedSponsorScope(admin);
    const term = await addTerm(admin, scope, start, end);
    const revision = uid();
    await insert(admin, 'sponsor_term_revisions', {
      ...row(scope, 'sponsor_term_revisions', true),
      id: revision,
      term_id: term,
    });
    await insert(admin, 'sponsor_revision_decisions', {
      ...row(scope, 'sponsor_revision_decisions', true),
      revision_id: revision,
    });
    const token = uid();
    const entry = await addEntry(admin, scope, term, scope.user, optOutTokenHash(token));
    await admin`update sponsor_roster_entries set outcome = 'seated', starts_at = ${start},
      conflict_decision = 'accepted', conflict_decided_at = ${start} where id = ${entry}`;
    await admin`delete from sponsor_mail_outbox where tenant_id = ${scope.tenant}`;
    const authority = () => paymentPortTestScheduledAuthority(scope.tenant);
    const enqueue = async (days?: number, state = 'queued', future = false) => {
      const id = uid();
      const due = new Date(seededAt + (future ? 86_400_000 : -1000)).toISOString();
      await insert(admin, 'sponsor_mail_outbox', {
        ...row(scope, 'sponsor_mail_outbox'),
        id,
        roster_entry_id: entry,
        kind: 'activation',
        idempotency_key: entryStartIdempotencyKey(entry, 'activation', days),
        state,
        next_attempt_at: due,
        attempts: state === 'unconfirmed' ? 2 : 0,
        terminal_at: state === 'queued' ? null : start,
        last_error_code: state === 'unconfirmed' ? 'email_suppressed' : null,
      });
      return id;
    };
    const run = () => runSponsorMailOutbox(authority(), deps, { now: new Date(), limit: 1 });
    const states = () =>
      peer`select id, state, attempts from sponsor_mail_outbox where roster_entry_id = ${entry}`;
    return { scope, term, entry, token, authority, enqueue, run, states };
  }

  await proveLocaleFailure({ fixture: await fixture(), deps, peer });

  const held = await fixture();
  const initial = await held.enqueue(undefined, 'unconfirmed'); // Migration proof establishes this legacy transformation.
  const day3 = await held.enqueue(3);
  const day10 = await held.enqueue(10, 'queued', true);
  expect(await held.run()).toEqual({ claimed: 0, outcomes: {} });
  await peer`update sponsor_mail_outbox set next_attempt_at = clock_timestamp() where id = ${day10}`;
  expect(await held.run()).toEqual({ claimed: 0, outcomes: {} });
  expect(await held.states()).toEqual(
    expect.arrayContaining([
      { id: day3, state: 'queued', attempts: 0 },
      { id: day10, state: 'queued', attempts: 0 },
    ])
  );
  expect(deps.sendActivation).not.toHaveBeenCalled();
  expect(deps.sendMail).not.toHaveBeenCalled();
  await peer`update sponsor_mail_outbox set state = 'skipped' where id = ${initial}`;
  expect(await held.run()).toEqual({ claimed: 1, outcomes: { sent: 1 } });

  const day3Hold = await fixture();
  await day3Hold.enqueue(undefined, 'sent');
  await day3Hold.enqueue(3, 'unconfirmed');
  await day3Hold.enqueue(10);
  expect(await day3Hold.run()).toEqual({ claimed: 0, outcomes: {} });

  const siblingRace = await fixture();
  const predecessor = await siblingRace.enqueue(undefined, 'sent');
  const followUp = await siblingRace.enqueue(3);
  deps.sendMail.mockClear();
  async function deferWhileIssuing() {
    const issuing = signal();
    const resume = signal();
    deps.sendActivation.mockImplementationOnce(async invite => {
      issuing.resolve();
      await resume.promise;
      return invite.deliver({
        ...template,
        to: invite.account.email,
        sendBy: invite.sendBy,
        canSend: () => true,
      });
    });
    const raced = siblingRace.run();
    await Promise.race([
      issuing.promise,
      raced.then(() => {
        throw new Error('No pending issuance');
      }),
    ]);
    try {
      await peer`update sponsor_mail_outbox set state = 'unconfirmed' where id = ${predecessor}`;
      expect(await claimDueMail(siblingRace.authority(), 1)).toEqual([]);
    } finally {
      resume.resolve();
    }
    expect(await raced).toEqual({ claimed: 1, outcomes: { deferred: 1 } });
  }
  for (let deferrals = 0; deferrals < 9; deferrals += 1) {
    await deferWhileIssuing();
    await peer`update sponsor_mail_outbox set state = 'sent' where id = ${predecessor}`;
  }
  expect(await siblingRace.states()).toContainEqual({ id: followUp, state: 'queued', attempts: 0 });
  expect(deps.sendMail).not.toHaveBeenCalled();
  expect(await siblingRace.run()).toEqual({ claimed: 1, outcomes: { sent: 1 } });
  expect(await siblingRace.states()).toContainEqual({ id: followUp, state: 'sent', attempts: 1 });
  expect(deps.sendMail).toHaveBeenCalledOnce();

  for (const afterAuthorization of [false, true]) {
    deps.sendMail.mockClear();
    deps.sendActivation.mockClear();
    const withdrawal = await fixture();
    await withdrawal.enqueue();
    const ready = signal();
    const release = signal();
    let issuancePid = 0;
    const pauseOnPeer = () =>
      peer.begin(async tx => {
        const [backend] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        issuancePid = backend.pid;
        ready.resolve();
        await release.promise;
      });
    if (afterAuthorization) {
      deps.sendMail.mockImplementationOnce(async (_to, _mail, handoff) => {
        const [marker] = await withdrawal.states();
        expect(marker?.state).toBe('dispatching');
        const deadline = handoff.sendBy;
        await pauseOnPeer();
        expect(handoff.sendBy).toBe(deadline);
        expect(handoff.canSend()).toBe(true);
        return { ok: true, transport: 'smtp' };
      });
    } else {
      deps.sendActivation.mockImplementationOnce(async invite => {
        await pauseOnPeer();
        return invite.deliver({
          ...template,
          to: invite.account.email,
          sendBy: invite.sendBy,
          canSend: () => true,
        });
      });
    }
    const worker = withdrawal.run();
    await Promise.race([
      ready.promise,
      worker.then(() => {
        throw new Error('No paused handoff');
      }),
    ]);
    try {
      await expect(commitWithdrawal(withdrawal, issuancePid, optOutByToken)).resolves.toEqual({
        ok: true,
        revoked: 2, // The seeded entry of this person at the same sponsor leaves as well.
      });
      const [committed] =
        await peer`select opted_out_at is not null as withdrew from sponsor_roster_entries where id = ${withdrawal.entry}`;
      expect(committed?.withdrew).toBe(true);
    } finally {
      release.resolve();
    }
    const outcome = afterAuthorization ? 'sent' : 'skipped';
    expect(await worker).toEqual({ claimed: 1, outcomes: { [outcome]: 1 } });
    expect(deps.sendMail).toHaveBeenCalledTimes(afterAuthorization ? 1 : 0);
    await withdrawal.enqueue(3);
    await withdrawal.enqueue(10);
    await peer`delete from sponsor_mail_outbox where roster_entry_id = ${withdrawal.entry} and kind = 'opt_out_confirmation'`;
    expect(await withdrawal.run()).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(await withdrawal.run()).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(deps.sendActivation).toHaveBeenCalledOnce();
    expect(deps.sendMail).toHaveBeenCalledTimes(afterAuthorization ? 1 : 0);
  }

  const shorter = await fixture();
  await shorter.enqueue();
  const provider = vi.fn();
  deps.sendActivation.mockImplementationOnce(async invite => {
    await peer`update sponsor_terms set terminated_effective_at = clock_timestamp() + interval '2 seconds',
      terminated_at = clock_timestamp(), terminated_by = ${shorter.scope.staff} where id = ${shorter.term}`;
    return invite.deliver({
      ...template,
      to: invite.account.email,
      sendBy: invite.sendBy,
      canSend: () => true,
    });
  });
  deps.sendMail.mockImplementationOnce(async (_to, _template, handoff) => {
    const [sample] = await peer<{ remaining: number }[]>`select greatest(0,
      extract(epoch from (terminated_effective_at - clock_timestamp())) * 1000)::float8 as remaining
      from sponsor_terms where id = ${shorter.term}`;
    expect(handoff.canSend()).toBe(true);
    await new Promise(resolve => setTimeout(resolve, Math.ceil(sample.remaining) + 25));
    if (handoff.canSend() && performance.now() < handoff.sendBy) provider();
    return { ok: false, code: 'transport_deadline_elapsed', retryable: false, detail: 'expired' };
  });
  expect(await shorter.run()).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
  expect(provider).not.toHaveBeenCalled();
}
