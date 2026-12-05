import assert from 'node:assert/strict';
import type postgres from 'postgres';
assert.ok(process.env.VITEST, 'B2a journal guards require the test runner');

export async function installJournalGuards(db: postgres.Sql | postgres.TransactionSql) {
  await db.unsafe(`create function b2a.terminal_time_guard() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
    declare previous_time timestamptz;
    begin
      if tg_table_name='finance_versions' then
        if new.revision<>2 then return new;end if;
        select p.occurred_at into previous_time from b2a.finance_versions p where p.tenant_id=new.tenant_id and p.legal_entity_id=new.legal_entity_id
          and p.list_id=new.list_id and p.import_row_id=new.import_row_id and p.revision=1;
      else
        if new.row_revision<>2 then return new;end if;
        select p.occurred_at into previous_time from b2a.row_versions p where p.tenant_id=new.tenant_id and p.legal_entity_id=new.legal_entity_id
          and p.list_id=new.list_id and p.import_row_id=new.import_row_id and p.row_revision=1;
      end if;
      if previous_time is null then raise foreign_key_violation using message='B2a predecessor unavailable',constraint='b2a_terminal_predecessor'; end if;
      if new.occurred_at<previous_time then raise check_violation using message='B2a terminal time decreased',constraint='b2a_terminal_time'; end if;
      return new;
    end $$;
    revoke all on function b2a.terminal_time_guard() from public;
    create trigger b2a_terminal_time before insert on b2a.finance_versions for each row execute function b2a.terminal_time_guard();
    create trigger b2a_terminal_time before insert on b2a.row_versions for each row execute function b2a.terminal_time_guard();`);
}
