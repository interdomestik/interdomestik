import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';

usePriorPaidCommandTemplate();

const sentinel = 'B2A_PRIVATE_SENTINEL';
const constraints = [
  { name: 'check', code: '23514', body: "new.evidence_class='B2A_PRIVATE_SENTINEL';" },
  { name: 'foreign-key', code: '23503', body: "new.member_user_id='B2A_PRIVATE_SENTINEL';" },
  {
    name: 'not-null',
    code: '23502',
    body: "new.member_user_id=null;new.recorder_authority='B2A_PRIVATE_SENTINEL';",
  },
  {
    name: 'unique',
    code: '23505',
    body: 'if pg_trigger_depth()=1 then insert into b2a.finance_versions select (new).*; end if;',
  },
] as const;
it.runIf(process.env.BILLING_RLS_INTEGRATION === '1').for(constraints)(
  'B2a sanitizes real $name failure and rolls all command effects back',
  { timeout: 30000 },
  async ({ code, body }, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      await f.db
        .unsafe(`create function b2a.inject_constraint() returns trigger language plpgsql set search_path=pg_catalog as $$
      begin ${body} return new;end $$;
      create trigger b2a_inject_constraint before insert on b2a.finance_versions for each row execute function b2a.inject_constraint()`);
      const result = await withCommandLocks(f, tx => verify(f, tx));
      expect(result).toEqual({ ok: false, code: 'invalid' });
      expect(JSON.stringify(result)).not.toContain(sentinel);
      const [failure] = await f.db`select sqlstate from b2a.failure_census`;
      expect(failure.sqlstate).toBe(code);
      const [counts] =
        await f.db`select (select count(*)::int from b2a.finance_versions) as finance,
      (select count(*)::int from b2a.receipts) as receipts,(select count(*)::int from b2a.audit) as audits`;
      expect(counts).toEqual({ finance: 0, receipts: 0, audits: 0 });
      await f.db.unsafe('drop trigger b2a_inject_constraint on b2a.finance_versions');
      expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({
        ok: true,
        status: 'verified',
      });
    });
  }
);
it
  .runIf(process.env.BILLING_RLS_INTEGRATION === '1')
  .for(['finance_versions', 'receipts', 'audit'])(
  'B2a rolls back an injected failure after the %s write without raw reporting',
  { timeout: 30000 },
  async (table, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      await f.db
        .unsafe(`create function b2a.inject_write_failure() returns trigger language plpgsql set search_path=pg_catalog as $$
      begin raise exception 'B2A_PRIVATE_SENTINEL' using errcode='23514',constraint='b2a_injected_write_failure';end $$;
      create trigger b2a_inject_write_failure after insert on b2a.${table} for each row execute function b2a.inject_write_failure()`);
      expect(await withCommandLocks(f, tx => verify(f, tx))).toEqual({
        ok: false,
        code: 'invalid',
      });
      const [failure] = await f.db`select sqlstate,constraint_name from b2a.failure_census`;
      expect(failure).toEqual({ sqlstate: '23514', constraint_name: 'b2a_injected_write_failure' });
      const [counts] =
        await f.db`select (select count(*)::int from b2a.finance_versions) as finance,
      (select count(*)::int from b2a.receipts) as receipts,(select count(*)::int from b2a.audit) as audits`;
      expect(counts).toEqual({ finance: 0, receipts: 0, audits: 0 });
    });
  }
);
