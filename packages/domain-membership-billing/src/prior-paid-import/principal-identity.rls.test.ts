import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { openDisposableClient } from '../../../database/src/disposable-client';
import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { quoteIdentifier, quoteSqlLiteral } from '../../../database/test/rls-test-connection';
import {
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
  verify,
} from './__tests__/commands.fixture';
import { withDecisionOperator } from './__tests__/decision-operators.fixture';
import { installFinanceWithdrawal } from './__tests__/finance-withdrawal.test-support';
import { installInvalidationCommands } from './__tests__/invalidation-commands.test-support';
import { withSourceRecorder } from './__tests__/source-recorder.test-support';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a preserves private principal denial after same-name Finance role recreation',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({ ok: true });
      const [{ login_oid: original }] =
        await f.db`select login_oid from b2a.principals where login=${f.operator}`;
      await f.finance.end({ timeout: 2 });
      await f.db.unsafe(
        `drop owned by ${quoteIdentifier(f.operator)};drop role ${quoteIdentifier(f.operator)}`
      );
      const password = randomUUID();
      await f.db.unsafe(
        `create role ${quoteIdentifier(f.operator)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
      );
      await f.db`grant usage on schema b2a to ${f.db(f.operator)}`;
      await f.db`grant execute on function b2a.prepare(text[],text[],text[]),b2a.verify_finance(text,text,text,text,text,text,text) to ${f.db(f.operator)}`;
      const [{ oid: current }] = await f.db`select oid from pg_roles where rolname=${f.operator}`;
      expect(current).not.toBe(original);
      const [{ database }] = await f.db`select current_database() database`;
      const url = new URL(process.env.DATABASE_URL!);
      url.pathname = '/' + database;
      url.username = f.operator;
      url.password = password;
      const recreated = openDisposableClient(url.toString(), {
        applicationName: 'b2a_recreated_finance',
      });
      try {
        expect(await withCommandLocks({ ...f, finance: recreated }, tx => verify(f, tx))).toEqual({
          ok: false,
          code: 'forbidden',
        });
        await expect(
          recreated`update b2a.principals set login_oid=${current} where login=${f.operator}`
        ).rejects.toMatchObject({ code: '42501' });
      } finally {
        await recreated.end({ timeout: 2 });
      }
    });
  },
  30000
);

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a exposes only exact command signatures with restricted owners and minimum columns',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        await installFinanceWithdrawal(f.db, f.owner);
        await installInvalidationCommands(f.db, f.owner);
        const [source] =
          await f.db`select legal_entity_id,source_key,submitted_by from public.membership_import_lists where id=${f.list}`;
        await withSourceRecorder(
          f.db,
          f.tenant,
          source.legal_entity_id,
          { kind: 'individual_source', id: source.source_key },
          source.submitted_by,
          async recorder => {
            const definers =
              await f.db`select p.proname,r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,
        exists(select from aclexplode(p.proacl) acl where acl.grantee=0 and acl.privilege_type='EXECUTE') as public_execute
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner where n.nspname='b2a' and p.prosecdef`;
            expect(definers.length).toBeGreaterThanOrEqual(9);
            for (const entry of definers)
              expect({ ...entry, proname: undefined }).toEqual({
                proname: undefined,
                rolcanlogin: false,
                rolsuper: false,
                rolbypassrls: false,
                rolcreaterole: false,
                rolcreatedb: false,
                public_execute: false,
              });
            const allowed = async (login: string) => {
              const rows =
                await f.db`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='b2a' and has_function_privilege(${login},p.oid,'EXECUTE') order by p.proname`;
              return rows.map(row => row.proname);
            };
            expect(await allowed(f.operator)).toEqual(['prepare', 'verify_finance']);
            expect(await allowed(o.login)).toEqual(['approve_list', 'prepare', 'reject_list']);
            expect(await allowed(recorder.login)).toEqual(['record_source']);
            const [columns] = await f.db`select
        has_column_privilege(${f.owner},'public.membership_import_lists','employer_approval_ref','SELECT') as employer,
        has_column_privilege(${f.owner},'public.membership_import_rows','email_alias_key','SELECT') as address,
        has_column_privilege(${f.owner},'public.membership_import_rows','review_facts','SELECT') as private,
        has_any_column_privilege(${f.owner},'b2a.sources','INSERT') as source_write`;
            expect(columns).toEqual({
              employer: false,
              address: false,
              private: false,
              source_write: false,
            });
          }
        );
      })
    );
  },
  30000
);

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a refuses stale recorder mapping after same-name role and EXECUTE grants are recreated',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      const [source] =
        await f.db`select legal_entity_id,source_key,submitted_by from public.membership_import_lists where id=${f.list}`;
      await withSourceRecorder(
        f.db,
        f.tenant,
        source.legal_entity_id,
        { kind: 'individual_source', id: source.source_key },
        source.submitted_by,
        async recorder => {
          const [{ login_oid: original }] =
            await f.db`select login_oid from b2a.source_recorder_principals where login=${recorder.login}`;
          await recorder.client.end({ timeout: 2 });
          await f.db.unsafe(
            `drop owned by ${quoteIdentifier(recorder.login)};drop role ${quoteIdentifier(recorder.login)}`
          );
          const password = randomUUID();
          await f.db.unsafe(
            `create role ${quoteIdentifier(recorder.login)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
          );
          await f.db`grant usage on schema b2a to ${f.db(recorder.login)}`;
          await f.db`grant execute on function b2a.record_source(text,text,text,text) to ${f.db(recorder.login)}`;
          const [{ oid: current }] =
            await f.db`select oid from pg_roles where rolname=${recorder.login}`;
          expect(current).not.toBe(original);
          const [{ database }] = await f.db`select current_database() database`;
          const url = new URL(process.env.DATABASE_URL!);
          url.pathname = '/' + database;
          url.username = recorder.login;
          url.password = password;
          const recreated = openDisposableClient(url.toString(), {
            applicationName: 'b2a_recreated_recorder',
          });
          const handle = randomUUID();
          try {
            const [{ result }] =
              await recreated`select b2a.record_source(${f.row},${handle},'oid-source-v2',${'e'.repeat(64)}) result`;
            expect(result).toEqual({ ok: false, code: 'forbidden' });
            expect(await f.db`select handle from b2a.sources where handle=${handle}`).toHaveLength(
              0
            );
            await expect(
              recreated`update b2a.source_recorder_principals set login_oid=${current} where login=${recorder.login}`
            ).rejects.toMatchObject({ code: '42501' });
          } finally {
            await recreated.end({ timeout: 2 });
          }
        }
      );
    });
  },
  30000
);
