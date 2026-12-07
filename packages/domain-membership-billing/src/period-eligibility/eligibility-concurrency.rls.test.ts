import { expect, it } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import { waitForLockWaiters } from '../../../database/test/exchange-rates-lock.fixture';
import {
  scratchServerMissing,
  tenantA,
  withEligibilityDatabase,
} from './__tests__/eligibility.fixture';
import { binding, signal, source } from './eligibility.rls.test-support';

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'synthetic PostgreSQL serializes source revocation, period readers and a new binding on the shared root',
  async context => {
    const skip = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (skip) return context.skip(skip);
    await withEligibilityDatabase(async ({ admin, seed }) => {
      const { createPeriodEligibilityReader, eligibilitySourceLockKey, eligibilityPeriodLockKey } =
        await import('./eligibility-reader.rls.test-support');
      const reader = createPeriodEligibilityReader(source);
      const authority = paymentPortTestScheduledAuthority(tenantA);
      const original = binding('company', 'company-one');
      await seed(original);
      const page = await reader.listCandidates(authority, { through: '2027-01-02', limit: 100 });
      if (!page.ok) throw new Error(page.code);
      const candidate = page.candidates.find(row => row.periodId === original.periodId);
      if (!candidate) throw new Error('Synthetic company candidate missing');
      const rootKey = eligibilitySourceLockKey(tenantA, original.sourceRootId);
      const periodKey = eligibilityPeriodLockKey(tenantA, original.periodId);
      const readerEntered = signal();
      const readerRelease = signal();
      let readerPid = 0;
      const reading = reader.withEligiblePeriod(authority, candidate, async () => {
        readerEntered.resolve();
        await readerRelease.promise;
        return 'authorized';
      });
      let revoke: Promise<unknown> | undefined;
      let periodWriter: Promise<unknown> | undefined;
      try {
        await Promise.race([
          readerEntered.promise,
          reading.then(() => {
            throw new Error('Reader did not enter');
          }),
        ]);
        const holders = await admin<{ pid: number }[]>`select distinct locks.pid
          from pg_locks locks join pg_stat_activity activity on activity.pid = locks.pid
          where activity.datname = current_database() and locks.locktype = 'advisory'
            and locks.mode = 'ShareLock' and locks.granted`;
        expect(holders).toHaveLength(1);
        readerPid = holders[0].pid;
        revoke = admin.begin(async tx => {
          await tx`select pg_advisory_xact_lock(hashtextextended(${rootKey}, 0))`;
          await tx`select pg_advisory_xact_lock(hashtextextended(${periodKey}, 0))`;
          await tx`update a0_source set revoked = true where tenant_id = ${tenantA} and root_id = ${original.sourceRootId}`;
        });
        periodWriter = admin.begin(async tx => {
          // This independent contender proves the period lock, without waiting on the root.
          await tx`select pg_advisory_xact_lock(hashtextextended(${periodKey}, 0))`;
        });
        await waitForLockWaiters(admin, readerPid, 2);
        readerRelease.resolve();
        expect(await reading).toEqual({ ok: true, value: 'authorized' });
        await Promise.all([revoke, periodWriter]);
      } finally {
        readerRelease.resolve();
        await Promise.allSettled([reading, revoke, periodWriter]);
      }
      expect(
        await reader.withEligiblePeriod(authority, candidate, async () => 'stale')
      ).toMatchObject({ ok: false });
      await admin`update a0_source set revoked = false where root_id = ${original.sourceRootId}`;
      const writerEntered = signal();
      const writerRelease = signal();
      let writerPid = 0;
      const writing = admin.begin(async tx => {
        const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        writerPid = pid;
        await tx`select pg_advisory_xact_lock(hashtextextended(${rootKey}, 0))`;
        await tx`select pg_advisory_xact_lock(hashtextextended(${periodKey}, 0))`;
        writerEntered.resolve();
        await writerRelease.promise;
        await tx`update a0_source set revoked = true where root_id = ${original.sourceRootId}`;
      });
      let blockedRead: ReturnType<typeof reader.withEligiblePeriod> | undefined;
      let bind: Promise<boolean> | undefined;
      try {
        await writerEntered.promise;
        blockedRead = reader.withEligiblePeriod(authority, candidate, async () => 'stale');
        const nextBinding = binding('company', 'company-two');
        const next = {
          ...nextBinding,
          sourceRootId: original.sourceRootId,
          evidence: { ...nextBinding.evidence!, sourceRootId: original.sourceRootId },
        };
        bind = admin.begin(async tx => {
          await tx`select pg_advisory_xact_lock(hashtextextended(${rootKey}, 0))`;
          const nextKey = eligibilityPeriodLockKey(tenantA, next.periodId);
          await tx`select pg_advisory_xact_lock(hashtextextended(${nextKey}, 0))`;
          const [current] = await tx<{ revoked: boolean }[]>`select revoked from a0_source
            where tenant_id = ${tenantA} and root_id = ${original.sourceRootId}`;
          if (!current || current.revoked) return false;
          await tx`insert into a0_period (tenant_id, period_id, root_id, binding) values
            (${tenantA}, ${next.periodId}, ${next.sourceRootId}, ${tx.json(next)})`;
          return true;
        });
        await waitForLockWaiters(admin, writerPid, 2);
        writerRelease.resolve();
        await writing;
        expect(await blockedRead).toMatchObject({ ok: false });
        expect(await bind).toBe(false);
        expect(
          await admin`select period_id from a0_period where period_id = 'company-two'`
        ).toHaveLength(0);
      } finally {
        writerRelease.resolve();
        await Promise.allSettled([writing, blockedRead, bind]);
      }
      // A rolled-back invalidation leaves the committed root eligible for the next reader.
      await admin`update a0_source set revoked = false where root_id = ${original.sourceRootId}`;
      await expect(
        admin.begin(async tx => {
          await tx`select pg_advisory_xact_lock(hashtextextended(${rootKey}, 0))`;
          await tx`update a0_source set revoked = true where root_id = ${original.sourceRootId}`;
          throw new Error('synthetic rollback');
        })
      ).rejects.toThrow('synthetic rollback');
      expect(
        await reader.withEligiblePeriod(authority, candidate, async () => 'after rollback')
      ).toEqual({ ok: true, value: 'after rollback' });
    });
  },
  30_000
);
