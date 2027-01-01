import { expect, vi, type Mock } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  type PaymentPortDatabase,
} from '../../../../database/test/exchange-rates.fixture';
import {
  insert,
  row,
  seedSponsorScope,
  uid,
  type Scope,
} from '../../../../database/test/sponsor-test-fixture';
import type { SponsorMailDeps, SponsorMailSummary } from '../mail-sender';
import { addEntry, addTerm } from './sponsor-privacy.test-support';

type ActivationInvite = Parameters<SponsorMailDeps['sendActivation']>[0];
type ProofMailKind = 'activation' | 'opt_out_confirmation';

export type Proof = {
  scope: Scope;
  entry: string;
  deps: {
    sendMail: Mock<SponsorMailDeps['sendMail']>;
    sendActivation: Mock<SponsorMailDeps['sendActivation']>;
  };
  enqueue: (kind: ProofMailKind, exhausted?: boolean) => Promise<string>;
  run: () => Promise<SponsorMailSummary>;
  outcome: (id: string) => PromiseLike<unknown>;
  expectFinished: (
    id: string,
    state: string,
    reason: string | null,
    attempts?: number
  ) => Promise<void>;
};

export const deliverActivation = (
  invite: ActivationInvite,
  canSend = () => true
): ReturnType<ActivationInvite['deliver']> =>
  invite.deliver({
    to: invite.account.email,
    sendBy: invite.sendBy,
    canSend,
    subject: 'Set your password',
    text: 'Set your password',
    html: '<p>Set your password</p>',
  });

export async function setup(
  { admin }: PaymentPortDatabase,
  bound = true,
  rosterEmail?: string
): Promise<Proof> {
  const [{ now }] = await admin<{ now: string }[]>`select clock_timestamp()::text as now`;
  const start = new Date(Date.parse(now) - 86_400_000).toISOString();
  const end = new Date(Date.parse(now) + 86_400_000).toISOString();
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
  const entry = await addEntry(admin, scope, term, bound ? scope.user : null, uid(), rosterEmail);
  if (bound) {
    await admin`update sponsor_roster_entries set outcome = 'seated', starts_at = ${start},
      conflict_decision = 'accepted', conflict_decided_at = ${start} where id = ${entry}`;
  }
  await admin`delete from sponsor_mail_outbox where tenant_id = ${scope.tenant}`;
  const { entryStartIdempotencyKey } = await import('../../sponsor-coverage/entry-start');
  const { runSponsorMailOutbox } = await import('../mail-sender');
  const deps = {
    locale: 'en',
    appUrl: 'https://example.test',
    secret: 'synthetic-fixture-secret',
    supportEmail: 'support@example.test',
    formatDate: (date: Date) => date.toISOString(),
    hasCredential: () => Promise.resolve(false),
    sendMail: vi.fn<SponsorMailDeps['sendMail']>(() =>
      Promise.resolve({ ok: true, transport: 'smtp' })
    ),
    sendActivation: vi.fn<SponsorMailDeps['sendActivation']>(invite => deliverActivation(invite)),
    reportError: vi.fn(),
  } satisfies SponsorMailDeps;
  const enqueue = async (kind: ProofMailKind, exhausted = false) => {
    const id = uid();
    await insert(admin, 'sponsor_mail_outbox', {
      ...row(scope, 'sponsor_mail_outbox'),
      id,
      roster_entry_id: entry,
      kind,
      idempotency_key: kind === 'activation' ? entryStartIdempotencyKey(entry, kind) : id,
      next_attempt_at: start,
      attempts: exhausted ? 8 : 0,
      state: exhausted ? 'claimed' : 'queued',
      lease_until: exhausted ? start : null,
    });
    return id;
  };
  const run = () =>
    runSponsorMailOutbox(paymentPortTestScheduledAuthority(scope.tenant), deps, {
      now: new Date(),
      limit: 10,
    });
  const outcome = (id: string) => admin`select state, attempts, last_error_code, lease_until,
    terminal_at is not null as terminal from sponsor_mail_outbox where id = ${id}`;
  const expectFinished = async (id: string, state: string, reason: string | null, attempts = 1) =>
    expect(await outcome(id)).toEqual([
      { state, attempts, last_error_code: reason, lease_until: null, terminal: true },
    ]);
  return { scope, entry, deps, enqueue, run, outcome, expectFinished };
}
