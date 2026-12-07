import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { quoteIdentifier } from '../../../database/test/rls-test-connection';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a PG16 command proves exact Finance versions, authority and immutable journal access',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      const [owner] =
        await f.db`select rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb from pg_roles where rolname=${f.owner}`;
      expect(owner).toEqual({
        rolcanlogin: false,
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
      });
      const [posture] =
        await f.db`select count(*)::int as count from pg_class c join pg_namespace n on c.relnamespace=n.oid
      where n.nspname='b2a' and c.relkind='r' and c.relrowsecurity and c.relforcerowsecurity and pg_get_userbyid(c.relowner)<>${f.owner}`;
      expect(posture.count).toBe(11);
      for (const patch of [{ actor: 'forged' }, { tenant: 'foreign' }, { token: 'expired' }]) {
        expect(await withCommandLocks(f, tx => verify(f, tx, 'denied', patch))).toEqual({
          ok: false,
          code: 'forbidden',
        });
      }
      expect(
        await withCommandLocks(f, tx => verify(f, tx, 'unknown', { handle: 'unknown' }))
      ).toEqual({ ok: false, code: 'proof_unavailable' });
      expect(
        await withCommandLocks(f, tx => verify(f, tx, 'wrong-row', { row: 'other-row' }))
      ).toEqual({ ok: false, code: 'proof_mismatch' });
      expect(
        await withCommandLocks(f, async tx => {
          await tx`select set_config('app.current_actor_id','forged',true),set_config('app.current_access_tenant_id','foreign',true)`;
          return verify(f, tx);
        })
      ).toMatchObject({ ok: true, status: 'verified' });
      const original = await withCommandLocks(f, tx => verify(f, tx));
      expect(original).toMatchObject({ ok: true, status: 'verified' });
      expect(await withCommandLocks(f, tx => verify(f, tx))).toEqual(original);
      expect(await withCommandLocks(f, tx => verify(f, tx, 'second-key'))).toEqual({
        ok: false,
        code: 'conflict',
      });
      expect(
        await withCommandLocks(f, tx => verify(f, tx, 'one', { digest: 'd'.repeat(64) }))
      ).toEqual({ ok: false, code: 'conflict' });
      expect(Object.keys(original).sort()).toEqual(['commandId', 'ok', 'status', 'versionId']);
      expect(await f.db`select revision from b2a.finance_versions`).toEqual([{ revision: 1 }]);
      for (const table of [
        'sources',
        'finance_versions',
        'row_versions',
        'principals',
        'finance_designations',
      ]) {
        await expect(f.finance.unsafe(`select * from b2a.${table}`)).rejects.toMatchObject({
          code: '42501',
        });
        await expect(f.runtime.unsafe(`select * from b2a.${table}`)).rejects.toMatchObject({
          code: '42501',
        });
        await expect(f.finance.unsafe(`truncate b2a.${table}`)).rejects.toMatchObject({
          code: '42501',
        });
      }
      await expect(f.finance.unsafe(`set role ${quoteIdentifier(f.owner)}`)).rejects.toMatchObject({
        code: '42501',
      });
      await expect(
        f.finance.unsafe("select b2a.has_lock('forged','ExclusiveLock')")
      ).rejects.toMatchObject({ code: '42501' });
      const [effects] = await f.db`select (select count(*) from membership_sales)::int as sales,
      (select count(*) from membership_ledger_entries where kind='charge')::int as charges,
      (select count(*) from lead_payment_attempts)::int as payments`;
      expect(effects).toEqual({ sales: 0, charges: 0, payments: 0 });
    });
  },
  30000
);
