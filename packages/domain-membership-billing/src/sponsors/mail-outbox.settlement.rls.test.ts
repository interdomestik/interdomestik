import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';

import {
  restricted,
  signal,
  waitForLockWaiters,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../database/test/exchange-rates.fixture';
import type { Tx } from '../../../database/test/sponsor-test-fixture';
import type { Proof } from './__tests__/mail-settlement.test-support';
import { grantSponsorProofAccess } from './__tests__/sponsor-privacy.test-support';

type SettlementFixture = typeof import('./__tests__/mail-settlement.test-support');

function pauseTransaction() {
  const ready = signal();
  const release = signal();
  let pid = 0;
  let waiter: Promise<void> | undefined;
  return {
    ready: ready.promise,
    release: release.resolve,
    waitForContender(observer: PaymentPortDatabase['admin'], contender: Promise<unknown>) {
      if (pid <= 0) throw new Error('Expected a paused PostgreSQL backend');
      waiter = waitForLockWaiters(observer, pid, 1);
      return whilePending(waiter, contender);
    },
    async drain(...tasks: (Promise<unknown> | undefined)[]) {
      release.resolve();
      await Promise.allSettled([waiter, ...tasks]);
    },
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

async function changeAddress(tx: Tx, scope: Proof['scope'], replacement: string) {
  // Use the auth writer's table lock and compare-and-swap on the old address.
  const previous = `${scope.user}@example.test`;
  await tx`lock table "user" in share row exclusive mode`;
  const updated = await tx`update "user" set email = ${replacement}, "emailVerified" = true
    where tenant_id = ${scope.tenant} and id = ${scope.user}
      and email = ${previous} returning email`;
  expect(updated).toEqual([{ email: replacement }]);
}

async function proveChangeFirst(db: PaymentPortDatabase, fixture: SettlementFixture) {
  const job = await fixture.setup(db);
  const id = await job.enqueue('activation');
  const issuing = signal();
  const authorize = signal();
  job.deps.sendActivation.mockImplementationOnce(async invite => {
    issuing.resolve();
    await authorize.promise;
    return fixture.deliverActivation(invite);
  });
  const change = pauseTransaction();
  const worker = job.run();
  let writer: Promise<unknown> | undefined;
  try {
    // Let the worker capture the old address before the writer takes its row lock.
    await whilePending(issuing.promise, worker);
    writer = db.peer.begin(async tx => {
      const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      await changeAddress(tx, job.scope, `${job.scope.user}+new@example.test`);
      await change.pause(pid);
    });
    await whilePending(change.ready, writer);
    authorize.resolve();
    await change.waitForContender(db.admin, worker);
    change.release();
    await writer;
    expect(await worker).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(job.deps.sendMail).not.toHaveBeenCalled();
    await job.expectFinished(id, 'skipped', 'recipient_changed');
  } finally {
    authorize.resolve();
    await change.drain(writer, worker);
  }
}

async function proveAuthorizationFirst(db: PaymentPortDatabase, fixture: SettlementFixture) {
  const context = await import('@interdomestik/database/tenant-authority-context');
  const job = await fixture.setup(db);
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
    return fixture.deliverActivation(invite);
  });
  const worker = job.run();
  let writer: Promise<unknown> | undefined;
  try {
    await whilePending(authorization.ready, worker);
    writer = db.peer.begin(tx =>
      changeAddress(tx, job.scope, `${job.scope.user}+new@example.test`)
    );
    await authorization.waitForContender(db.admin, writer);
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
    await authorization.drain(writer, worker);
    route.mockRestore();
  }
}

async function proveInvalidRecipient(
  db: PaymentPortDatabase,
  fixture: SettlementFixture,
  bound: boolean
) {
  const stored = 'Fixture <other@example.test>';
  // A roster address is set once, so the unbound entry holds the bad one from its insert.
  const job = await fixture.setup(db, bound, bound ? undefined : stored);
  const id = await job.enqueue('opt_out_confirmation');
  const { admin } = db;
  const read = () =>
    bound
      ? admin`select email from "user" where id = ${job.scope.user}`
      : admin`select email_normalized as email from sponsor_roster_entries where id = ${job.entry}`;
  if (bound) await admin`update "user" set email = ${stored} where id = ${job.scope.user}`;
  expect(await job.run()).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
  expect(job.deps.sendMail).not.toHaveBeenCalled();
  expect(job.deps.sendActivation).not.toHaveBeenCalled();
  expect(await read()).toEqual([{ email: stored }]);
  await job.expectFinished(id, 'skipped', 'recipient_missing');
}

async function proveMarkerCommit(db: PaymentPortDatabase, fixture: SettlementFixture) {
  const job = await fixture.setup(db);
  const id = await job.enqueue('activation');
  const marker = pauseTransaction();
  let writing: Promise<unknown> | undefined;
  vi.useFakeTimers({ toFake: ['performance'] });
  job.deps.sendActivation.mockImplementationOnce(async ({ sendBy }) => {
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
    // Close the callback's send window while PostgreSQL still holds the live lease.
    vi.advanceTimersByTime(Math.ceil(sendBy - performance.now()));
    return 'held';
  });
  const worker = job.run();
  try {
    await whilePending(marker.ready, worker);
    await marker.waitForContender(db.admin, worker);
    expect(await job.outcome(id)).toMatchObject([{ state: 'claimed' }]);
    marker.release();
    await writing;
    expect(await worker).toEqual({ claimed: 1, outcomes: { skipped: 1 } });
    expect(await job.run()).toEqual({ claimed: 0, outcomes: {} });
    expect(job.deps.sendActivation).toHaveBeenCalledOnce();
    const [[closedInvite]] = job.deps.sendActivation.mock.calls;
    await expect(fixture.deliverActivation(closedInvite, () => false)).resolves.toMatchObject({
      ok: false,
      code: 'transport_deadline_elapsed',
    });
    expect(job.deps.sendMail).not.toHaveBeenCalled();
    await job.expectFinished(id, 'skipped', 'expired');
  } finally {
    await marker.drain(writing, worker);
    vi.useRealTimers();
  }
}

async function proveExhaustedClaims(db: PaymentPortDatabase, fixture: SettlementFixture) {
  const job = await fixture.setup(db);
  const first = await job.enqueue('opt_out_confirmation', true);
  const second = await job.enqueue('opt_out_confirmation', true);
  expect(await job.run()).toEqual({ claimed: 0, outcomes: { failed: 2 } });
  expect(await job.run()).toEqual({ claimed: 0, outcomes: {} });
  expect(job.deps.sendMail).not.toHaveBeenCalled();
  expect(job.deps.sendActivation).not.toHaveBeenCalled();
  const ids = [first, second];
  const audits = await db.admin`select entity_id, metadata ->> 'code' as code from audit_log
    where tenant_id = ${job.scope.tenant} and action = 'sponsor_mail.failed'
      and entity_id in ${db.admin(ids)}`;
  expect(audits).toHaveLength(ids.length);
  for (const id of ids) {
    expect(audits).toContainEqual({ entity_id: id, code: 'lease_expired' });
    await job.expectFinished(id, 'failed', 'lease_expired', 8);
  }
}

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'records restricted sponsor mail outcomes through address changes, held activation and exhausted claims',
  async () => {
    vi.resetModules();
    await withPaymentPortDatabase(async db => {
      await grantSponsorProofAccess(db.admin);
      // Load the mint and sender after the reset, once the disposable connection is configured.
      const fixture = await import('./__tests__/mail-settlement.test-support');
      await proveChangeFirst(db, fixture);
      await proveAuthorizationFirst(db, fixture);
      await proveInvalidRecipient(db, fixture, true);
      await proveInvalidRecipient(db, fixture, false);
      await proveMarkerCommit(db, fixture);
      await proveExhaustedClaims(db, fixture);
    });
  },
  180_000
);
