import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';

import {
  paymentPortTestScheduledAuthority,
  restricted,
  signal,
  waitForLockWaiters,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../database/test/exchange-rates.fixture';
import {
  insert,
  row,
  seedSponsorScope,
  uid,
  type Tx,
} from '../../../database/test/sponsor-test-fixture';
import {
  addEntry,
  addTerm,
  grantSponsorProofAccess,
} from './__tests__/sponsor-privacy.test-support';
import type { SponsorMailDeps } from './mail-sender';

function pauseTransaction() {
  const ready = signal();
  const release = signal();
  let pid = 0;
  return {
    ready: ready.promise,
    release: release.resolve,
    blocker: () => pid,
    async pause(backend: number) {
      pid = backend;
      ready.resolve();
      await release.promise;
    },
  };
}

async function whilePending(event: Promise<void>, task: Promise<unknown>) {
  await Promise.race([
    event,
    task.then(() => {
      throw new Error('The transaction finished before the expected race event');
    }),
  ]);
}

const deliverActivation: SponsorMailDeps['sendActivation'] = invite =>
  invite.deliver({
    to: invite.account.email,
    sendBy: invite.sendBy,
    canSend: () => true,
    subject: 'Set your password',
    text: 'Set your password',
    html: '<p>Set your password</p>',
  });

async function setup({ admin }: PaymentPortDatabase, bound = true) {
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
  const entry = await addEntry(admin, scope, term, bound ? scope.user : null, uid());
  if (bound) {
    await admin`update sponsor_roster_entries set outcome = 'seated', starts_at = ${start},
      conflict_decision = 'accepted', conflict_decided_at = ${start} where id = ${entry}`;
  }
  await admin`delete from sponsor_mail_outbox where tenant_id = ${scope.tenant}`;
  const { entryStartIdempotencyKey } = await import('../sponsor-coverage/entry-start');
  const { runSponsorMailOutbox } = await import('./mail-sender');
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
    sendActivation: vi.fn(deliverActivation),
    reportError: vi.fn(),
  } satisfies SponsorMailDeps;
  const enqueue = async (kind: 'activation' | 'opt_out_confirmation', exhausted = false) => {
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

type Proof = Awaited<ReturnType<typeof setup>>;

async function changeAddress(tx: Tx, scope: Proof['scope'], replacement: string) {
  // Use the auth writer's table lock and compare-and-swap on the old address.
  const previous = `${scope.user}@example.test`;
  await tx`lock table "user" in share row exclusive mode`;
  const updated = await tx`update "user" set email = ${replacement}, "emailVerified" = true
    where tenant_id = ${scope.tenant} and id = ${scope.user}
      and email = ${previous} returning email`;
  expect(updated).toEqual([{ email: replacement }]);
}

async function proveChangeFirst(db: PaymentPortDatabase) {
  const job = await setup(db);
  const id = await job.enqueue('activation');
  const change = pauseTransaction();
  const writer = db.peer.begin(async tx => {
    const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    await changeAddress(tx, job.scope, `${job.scope.user}+new@example.test`);
    await change.pause(pid);
  });
  let worker: ReturnType<Proof['run']> | undefined;
  try {
    await whilePending(change.ready, writer);
    worker = job.run();
    await whilePending(waitForLockWaiters(db.admin, change.blocker(), 1), worker);
    change.release();
    await writer;
    expect(await worker).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(job.deps.sendMail).not.toHaveBeenCalled();
    await job.expectFinished(id, 'skipped', 'recipient_changed');
  } finally {
    change.release();
    await Promise.allSettled([writer, worker]);
  }
}

async function proveAuthorizationFirst(db: PaymentPortDatabase) {
  const context = await import('@interdomestik/database/tenant-authority-context');
  const job = await setup(db);
  const id = await job.enqueue('activation');
  const authorization = pauseTransaction();
  const run = context.withTenantAuthority;
  const route = vi.spyOn(context, 'withTenantAuthority');
  job.deps.sendActivation.mockImplementationOnce(invite => {
    route.mockImplementationOnce((authority, work) =>
      run(authority, async tx => {
        const result = await work(tx);
        const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        await authorization.pause(pid);
        return result;
      })
    );
    return deliverActivation(invite);
  });
  const worker = job.run();
  let writer: Promise<unknown> | undefined;
  try {
    await whilePending(authorization.ready, worker);
    writer = db.peer.begin(tx =>
      changeAddress(tx, job.scope, `${job.scope.user}+new@example.test`)
    );
    await whilePending(waitForLockWaiters(db.admin, authorization.blocker(), 1), writer);
    expect(await job.outcome(id)).toMatchObject([{ state: 'claimed' }]);
    expect(job.deps.sendMail).not.toHaveBeenCalled();
    authorization.release();
    await writer;
    expect(await worker).toEqual({ claimed: 1, outcomes: { sent: 1 } });
    expect(job.deps.sendMail).toHaveBeenCalledExactlyOnceWith(
      `${job.scope.user}@example.test`,
      expect.anything(),
      expect.anything(),
      true
    );
    await job.expectFinished(id, 'sent', null);
  } finally {
    authorization.release();
    await Promise.allSettled([writer, worker]);
    route.mockRestore();
  }
}

async function proveInvalidRecipient(db: PaymentPortDatabase, bound: boolean) {
  const job = await setup(db, bound);
  const id = await job.enqueue('opt_out_confirmation');
  const stored = 'Fixture <other@example.test>';
  const { admin } = db;
  const read = () =>
    bound
      ? admin`select email from "user" where id = ${job.scope.user}`
      : admin`select email_normalized as email from sponsor_roster_entries where id = ${job.entry}`;
  if (bound) await admin`update "user" set email = ${stored} where id = ${job.scope.user}`;
  else
    await admin`update sponsor_roster_entries set email_normalized = ${stored} where id = ${job.entry}`;
  expect(await job.run()).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
  expect(job.deps.sendMail).not.toHaveBeenCalled();
  expect(job.deps.sendActivation).not.toHaveBeenCalled();
  expect(await read()).toEqual([{ email: stored }]);
  await job.expectFinished(id, 'skipped', 'recipient_missing');
}

async function proveMarkerCommit(db: PaymentPortDatabase) {
  const job = await setup(db);
  const id = await job.enqueue('activation');
  const marker = pauseTransaction();
  let writing: Promise<unknown> | undefined;
  job.deps.sendActivation.mockImplementationOnce(async () => {
    writing = restricted(db.peer, job.scope.tenant, async tx => {
      const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      // Stage the callback's marker on a second restricted connection, even in the pool-of-one lane.
      const marked =
        await tx`update sponsor_mail_outbox set state = 'dispatching', last_error_code = null
        where id = ${id} and tenant_id = ${job.scope.tenant} and state = 'claimed'
          and lease_until > clock_timestamp() returning id`;
      expect(marked).toEqual([{ id }]);
      await marker.pause(pid);
    });
    await whilePending(marker.ready, writing);
    return 'held';
  });
  const worker = job.run();
  try {
    await whilePending(marker.ready, worker);
    await whilePending(waitForLockWaiters(db.admin, marker.blocker(), 1), worker);
    marker.release();
    await writing;
    expect(await worker).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(await job.run()).toEqual({ claimed: 0, outcomes: {} });
    expect(job.deps.sendActivation).toHaveBeenCalledOnce();
    expect(job.deps.sendMail).not.toHaveBeenCalled();
    await job.expectFinished(id, 'skipped', 'expired');
  } finally {
    marker.release();
    await Promise.allSettled([writing, worker]);
  }
}

async function proveExhaustedClaims(db: PaymentPortDatabase) {
  const job = await setup(db);
  const first = await job.enqueue('opt_out_confirmation', true);
  const second = await job.enqueue('opt_out_confirmation', true);
  expect(await job.run()).toEqual({ claimed: 0, outcomes: { failed: 2 } });
  expect(await job.run()).toEqual({ claimed: 0, outcomes: {} });
  expect(job.deps.sendMail).not.toHaveBeenCalled();
  for (const id of [first, second]) {
    await job.expectFinished(id, 'failed', 'lease_expired', 8);
  }
}

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'records restricted sponsor mail outcomes through address changes, held activation and exhausted claims',
  async () => {
    vi.resetModules();
    await withPaymentPortDatabase(async db => {
      await grantSponsorProofAccess(db.admin);
      await proveChangeFirst(db);
      await proveAuthorizationFirst(db);
      await proveInvalidRecipient(db, true);
      await proveInvalidRecipient(db, false);
      await proveMarkerCommit(db);
      await proveExhaustedClaims(db);
    });
  },
  180_000
);
