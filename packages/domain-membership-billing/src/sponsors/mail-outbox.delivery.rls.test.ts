import { expect, it, vi } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
  withPaymentPortDatabase,
} from '../../../database/test/exchange-rates.fixture';
import { insert, row, seedSponsorScope, uid } from '../../../database/test/sponsor-test-fixture';
import type { SponsorMailDeps } from './mail-sender';
import {
  addEntry,
  addTerm,
  grantSponsorProofAccess,
} from './__tests__/sponsor-privacy.test-support';

const START = '2051-01-01T00:00:00.000Z';
// The Skopje day before this end is 31 May 2051, so the notice is due from 30 April.
const END = '2051-05-31T22:00:00.000Z';
const MINUTE = 60_000;

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'delivers the company notice once after a lost claim, fails it at the limit, repeats nothing and splits two runs',
  async () => {
    await withPaymentPortDatabase(async ({ admin, peer }) => {
      await grantSponsorProofAccess(admin);
      const scope = await seedSponsorScope(admin);
      const other = await seedSponsorScope(admin);
      const term = await addTerm(admin, scope, START, END);
      await admin`delete from sponsor_mail_outbox`;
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
      const addSeat = async (userId: string, hash: string) => {
        const id = await addEntry(admin, scope, term, userId, hash);
        await admin`update sponsor_roster_entries set outcome = 'seated', starts_at = ${START},
          conflict_decision = 'accepted', conflict_decided_at = ${START} where id = ${id}`;
        return id;
      };
      const entry = await addSeat(scope.user, 'hash-one');
      const { listRenewalNoticesNeedingAttention } = await import('../renewal-notices');
      const { queueRenewalNotices } = await import('./mail-producers');
      const outbox = await import('./mail-outbox');
      const { claimDueMail, finishMail } = outbox;
      const { runSponsorMailOutbox } = await import('./mail-sender');
      // Minted at the test clock for every use: an authority expires.
      const authority = () => paymentPortTestScheduledAuthority(scope.tenant);
      const deps = {
        locale: 'en',
        secret: 'synthetic-fixture-secret',
        appUrl: 'https://example.test',
        supportEmail: 'support@example.test',
        formatDate: (date: Date) => date.toISOString().slice(0, 10),
        hasCredential: () => Promise.resolve(false),
        sendMail: vi.fn<SponsorMailDeps['sendMail']>(() =>
          Promise.resolve({ ok: true, transport: 'smtp' })
        ),
        sendActivation: vi.fn<SponsorMailDeps['sendActivation']>(() => Promise.resolve('unsent')),
        reportError: vi.fn(),
      } satisfies SponsorMailDeps;
      let clock = new Date('2051-04-29T12:00:00.000Z');
      const at = (time: string | number) => {
        clock = new Date(time);
        vi.setSystemTime(clock);
      };
      const run = () => runSponsorMailOutbox(authority(), deps, { now: clock, limit: 10 });
      const dueNow = async () => {
        await admin`update sponsor_mail_outbox set next_attempt_at = clock_timestamp() - interval '1 second' where state = 'queued'`;
      };
      const rows = () => admin`select id, roster_entry_id, kind, state, attempts, last_error_code
        from sponsor_mail_outbox order by roster_entry_id, id`;

      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        // One calendar month before the last covered day, not 30 days; a second enqueue adds nothing.
        at('2051-04-29T12:00:00.000Z');
        expect(await queueRenewalNotices(authority(), clock)).toBe(0);
        at('2051-04-30T12:00:00.000Z');
        expect(await queueRenewalNotices(authority(), clock)).toBe(1);
        expect(await queueRenewalNotices(authority(), clock)).toBe(0);

        await dueNow();
        // Case 1: the run stops after its claim. Only an expired lease gives the notice back.
        expect(await claimDueMail(authority(), 10)).toHaveLength(1);
        at(clock.getTime() + 9 * MINUTE);
        expect(await run()).toEqual({ claimed: 0, outcomes: {} });
        at(clock.getTime() + 2 * MINUTE);
        await admin`update sponsor_mail_outbox set lease_until = clock_timestamp() - interval '1 second' where state = 'claimed'`;
        expect(await run()).toEqual({ claimed: 1, outcomes: { sent: 1 } });
        expect(deps.sendMail).toHaveBeenCalledExactlyOnceWith(
          `${scope.user}@example.test`,
          expect.objectContaining({ html: expect.any(String), text: expect.any(String) }),
          expect.objectContaining({ id: expect.any(String), canSend: expect.any(Function) })
        );
        expect(await rows()).toMatchObject([
          { roster_entry_id: entry, kind: 'renewal_notice', state: 'sent', attempts: 2 },
        ]);

        // Only one worker can observe the committed authorization, even when it cannot finish.
        await admin`delete from sponsor_mail_outbox`;
        expect(await queueRenewalNotices(authority(), clock)).toBe(1);
        await dueNow();
        const observed = deps.sendMail.mock.calls.length;
        deps.sendMail.mockImplementationOnce(async (_to, _template, handoff) => {
          const [marker] =
            await peer`select state, lease_until::text from sponsor_mail_outbox where id = ${handoff.id}`;
          expect(marker?.state).toBe('dispatching');
          expect(
            await finishMail(
              paymentPortTestScheduledAuthority(other.tenant),
              { id: handoff.id, leaseUntil: marker?.lease_until },
              'dispatching',
              { state: 'sent' }
            )
          ).toBe('lease_lost');
          expect(
            await finishMail(authority(), { id: handoff.id, leaseUntil: END }, 'dispatching', {
              state: 'sent',
            })
          ).toBe('lease_lost');
          expect(await run()).toEqual({ claimed: 0, outcomes: {} });
          const [expired] = await peer<{ lease: string }[]>`
            update sponsor_mail_outbox set lease_until = clock_timestamp()
            where id = ${handoff.id} returning lease_until::text as lease`;
          expect(
            await finishMail(
              authority(),
              { id: handoff.id, leaseUntil: expired.lease },
              'dispatching',
              { state: 'sent' }
            )
          ).toBe('lease_lost');
          return { ok: true, transport: 'smtp' };
        });
        expect(await run()).toEqual({ claimed: 1, outcomes: { unconfirmed: 1 } });
        expect(await run()).toEqual({ claimed: 0, outcomes: {} });
        expect(deps.sendMail).toHaveBeenCalledTimes(observed + 1);
        expect(await rows()).toMatchObject([{ state: 'dispatching' }]);
        deps.sendMail.mockClear();
        // Case 3: a second run and a second enqueue after the finished run.
        at(clock.getTime() + 60 * MINUTE);
        expect(await run()).toEqual({ claimed: 0, outcomes: {} });
        expect(await queueRenewalNotices(authority(), clock)).toBe(0);
        expect(deps.sendMail).not.toHaveBeenCalled();

        // Case 2: a refused send is stored, retried later and failed at the eighth attempt.
        await admin`delete from sponsor_mail_outbox`;
        expect(await queueRenewalNotices(authority(), clock)).toBe(1);
        await dueNow();
        deps.sendMail.mockClear().mockResolvedValue({
          ok: false,
          code: 'smtp_pre_acceptance',
          retryable: true,
          detail: 'private fixture detail',
        });
        for (const attempts of [1, 2, 3, 4, 5, 6, 7]) {
          expect(await run()).toEqual({ claimed: 1, outcomes: { queued: 1 } });
          expect(await rows()).toMatchObject([
            { state: 'queued', attempts, last_error_code: 'smtp_pre_acceptance' },
          ]);
          expect(await run()).toEqual({ claimed: 0, outcomes: {} });
          await dueNow();
        }
        expect(await run()).toEqual({ claimed: 1, outcomes: { failed: 1 } });
        expect(await rows()).toMatchObject([
          { state: 'failed', attempts: 8, last_error_code: 'smtp_pre_acceptance' },
        ]);
        expect(await run()).toEqual({ claimed: 0, outcomes: {} });
        expect(deps.sendMail).toHaveBeenCalledTimes(8);
        // It stands in the one staff list, for staff of this tenant only.
        const listed = (role: string, tenant = scope.tenant) =>
          listRenewalNoticesNeedingAttention(paymentPortTestSession(tenant, 'person-1', role));
        expect(await listed('staff')).toEqual([
          expect.objectContaining({
            source: 'company',
            kind: 'failed',
            memberUserId: scope.user,
            periodEnd: '2051-05-31',
            attempts: 8,
            lastErrorCode: 'provider_refused',
          }),
        ]);
        expect(await listed('staff', other.tenant)).toEqual([]);
        await expect(listed('member')).rejects.toThrow('Only staff');

        await admin`delete from sponsor_mail_outbox`;
        expect(await queueRenewalNotices(authority(), clock)).toBe(1);
        await dueNow();
        deps.sendMail.mockClear().mockResolvedValue({ ok: true, transport: 'smtp' });
        const lostReply = vi.spyOn(outbox, 'finishMail').mockImplementationOnce(async (...args) => {
          expect(await finishMail(...args)).toBe('sent');
          throw new Error('lost finish reply');
        });
        try {
          expect(await run()).toEqual({ claimed: 1, outcomes: { sent: 1 } });
          expect(await run()).toEqual({ claimed: 0, outcomes: {} });
          expect(deps.sendMail).toHaveBeenCalledOnce();
          expect(deps.reportError).toHaveBeenCalledWith('finish_write_failed');
        } finally {
          lostReply.mockRestore();
        }

        await admin`delete from sponsor_mail_outbox`;
        expect(await queueRenewalNotices(authority(), clock)).toBe(1);
        await dueNow();
        deps.sendMail.mockClear();
        const lostWrite = vi
          .spyOn(outbox, 'finishMail')
          .mockRejectedValueOnce(new Error('lost finish'));
        const lostRead = vi
          .spyOn(outbox, 'readMailFinish')
          .mockRejectedValueOnce(new Error('read unavailable'));
        try {
          expect(await run()).toEqual({ claimed: 1, outcomes: { unconfirmed: 1 } });
          expect(deps.reportError).toHaveBeenCalledWith('finish_read_failed');
          expect(await rows()).toMatchObject([{ state: 'dispatching' }]);
          await admin`update sponsor_mail_outbox set lease_until = clock_timestamp() where state = 'dispatching'`;
          expect(await run()).toEqual({ claimed: 0, outcomes: {} });
          expect(deps.sendMail).toHaveBeenCalledOnce();
        } finally {
          lostRead.mockRestore();
          lostWrite.mockRestore();
        }

        await admin`delete from sponsor_mail_outbox`;
        expect(await queueRenewalNotices(authority(), clock)).toBe(1);
        await admin`update sponsor_mail_outbox set state = 'claimed', attempts = 8,
          lease_until = clock_timestamp() - interval '1 second'`;
        expect(await run()).toEqual({ claimed: 0, outcomes: { failed: 1 } });
        expect(await rows()).toMatchObject([
          { state: 'failed', attempts: 8, last_error_code: 'lease_expired' },
        ]);
        expect(deps.sendMail).toHaveBeenCalledOnce();

        // Case 4: while one run holds an item, a second one takes the other and never waits for it.
        await admin`delete from sponsor_mail_outbox`;
        await addSeat(scope.staff, 'hash-two');
        expect(await queueRenewalNotices(authority(), clock)).toBe(2);
        await dueNow();
        const [held, free] = (await rows()).map(row => String(row.id));
        await peer.begin(async tx => {
          await tx`select id from sponsor_mail_outbox where id = ${held} for update`;
          expect(await claimDueMail(authority(), 10)).toEqual([
            expect.objectContaining({ id: free, leaseUntil: expect.any(String) }),
          ]);
        });
        expect(await claimDueMail(authority(), 10)).toEqual([
          expect.objectContaining({ id: held, leaseUntil: expect.any(String) }),
        ]);
      } finally {
        vi.useRealTimers();
      }
    });
  },
  180_000
);
