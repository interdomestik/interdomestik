import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { listProjection } from './command-projections.test-support';

assert.ok(process.env.VITEST, 'B2a consistency SQL requires the test runner');

export async function installDecisionConsistency(db: postgres.Sql | postgres.TransactionSql) {
  await db.unsafe(`
    create function b2a.decision_consistency() returns trigger language plpgsql
      security invoker set search_path=pg_catalog as $$
    declare source record; approval public.membership_prior_paid_list_revisions;
      data jsonb; source_id text; source_tenant text;
    begin
      data=to_jsonb(new); source_tenant=data->>'tenant_id';
      source_id=case when tg_table_name='membership_import_lists' then data->>'id' else data->>'list_id' end;
      select ${listProjection} into source from public.membership_import_lists source_list where tenant_id=source_tenant and id=source_id;
      select * into approval from public.membership_prior_paid_list_revisions where tenant_id=source_tenant and list_id=source_id and revision=1;
      if source.decision='approved' then
        if approval.list_id is null or approval.digest is distinct from source.digest
          or approval.actor_user_id is distinct from source.decided_by or approval.occurred_at is distinct from source.decided_at
          or (select count(*) from b2a.row_versions r where r.tenant_id=source_tenant and r.list_id=source_id and r.row_revision=1)<>source.row_count then
          raise check_violation using message='B2a decision linkage refused',constraint='b2a_decision_linkage';
        end if;
      elsif approval.list_id is not null then
        raise check_violation using message='B2a approval requires the matching source decision',constraint='b2a_decision_linkage';
      end if;
      if tg_table_name='membership_prior_paid_list_revisions' and (data->>'revision')::integer=2
        and (data->>'occurred_at')::timestamptz<approval.occurred_at then
        raise check_violation using message='B2a decreasing event time refused',constraint='b2a_decision_time';
      end if;
      return null;
    end $$;
    revoke all on function b2a.decision_consistency() from public;
    create constraint trigger b2a_decision_consistency after insert or update on public.membership_import_lists
      deferrable initially deferred for each row execute function b2a.decision_consistency();
    create constraint trigger b2a_decision_consistency after insert on public.membership_prior_paid_list_revisions
      deferrable initially deferred for each row execute function b2a.decision_consistency();
  `);
}
