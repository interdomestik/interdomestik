import { expect, it } from 'vitest';
import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a refuses unleased transaction/session locks, period-before-root and stale lease replay',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      const authority = 'authority:' + f.designation;
      const root = JSON.stringify(['wp07:eligibility:source', f.tenant, f.list]);
      for (const session of [false, true])
        await f.finance.begin(async tx => {
          try {
            if (session) {
              await tx`select pg_advisory_lock_shared(hashtextextended(${authority},0)),pg_advisory_lock(hashtextextended(${root},0))`;
            } else {
              await tx`select pg_advisory_xact_lock_shared(hashtextextended(${authority},0)),pg_advisory_xact_lock(hashtextextended(${root},0))`;
            }
            expect(await verify(f, tx)).toEqual({ ok: false, code: 'forbidden' });
            const [{ prepared }] =
              await tx`select b2a.prepare(${tx.array([f.designation])}::text[],${tx.array([f.list])}::text[],'{}') as prepared`;
            expect(prepared).toEqual({ ok: false, code: 'forbidden' });
          } finally {
            if (session)
              await tx`select pg_advisory_unlock_shared(hashtextextended(${authority},0)),pg_advisory_unlock(hashtextextended(${root},0))`;
          }
        });
      await f.finance.begin(async tx => {
        const period = JSON.stringify(['wp07:eligibility:period', f.tenant, 'synthetic-period']);
        await tx`select pg_advisory_xact_lock_shared(hashtextextended(${period},0))`;
        const [{ prepared }] =
          await tx`select b2a.prepare(${tx.array([f.designation])}::text[],${tx.array([f.list])}::text[],${tx.array(['synthetic-period'])}::text[]) as prepared`;
        expect(prepared).toEqual({ ok: false, code: 'forbidden' });
        expect(await verify(f, tx)).toEqual({ ok: false, code: 'forbidden' });
      });
      expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({ ok: true });
      await f.finance.begin(async tx => {
        await tx`select pg_advisory_xact_lock_shared(hashtextextended(${authority},0)),pg_advisory_xact_lock(hashtextextended(${root},0))`;
        expect(await verify(f, tx)).toEqual({ ok: false, code: 'forbidden' });
      });
      await expect(
        f.finance`insert into b2a.lock_leases values(pg_backend_pid(),txid_current(),session_user,'{}','{}','{}',false)`
      ).rejects.toMatchObject({ code: '42501' });
    });
  },
  30000
);

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a trusted preparation canonicalizes actual numeric root keys despite reverse caller order',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      const roots = ['synthetic-root-b', 'synthetic-root-a', 'synthetic-root-b'];
      const transaction = await f.finance.begin(async tx => {
        const [{ prepared }] =
          await tx`select b2a.prepare(${tx.array([f.designation])}::text[],${tx.array(roots)}::text[],'{}') as prepared`;
        expect(prepared).toEqual({ ok: true });
        const [{ id, pid }] = await tx`select txid_current()::text id,pg_backend_pid() pid`;
        return { id, pid };
      });
      const [lease] =
        await f.db`select root_keys,authority_keys,period_keys,shared_roots from b2a.lock_leases
      where transaction_id=${transaction.id}::bigint and backend_pid=${transaction.pid}`;
      const keys = lease.root_keys.map((key: unknown) => String(key));
      expect(keys).toHaveLength(2);
      expect(keys).toEqual(
        [...keys].sort((left, right) => (BigInt(left) < BigInt(right) ? -1 : 1))
      );
      expect(lease.shared_roots).toBe(false);
      expect(lease.period_keys).toEqual([]);
      expect(lease.authority_keys).toHaveLength(1);
    });
  },
  30000
);
