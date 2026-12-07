import type postgres from 'postgres';
import { quoteIdentifier } from '../../../../../database/test/rls-test-connection';

/** An authenticated synthetic mutation role; never a table owner or projection reader. */
export async function installJuristWriterSchema(db: postgres.Sql, writer: string) {
  const role = quoteIdentifier(writer);
  const scope = (table: string) => `exists (select 1 from d1_writer_principals p
    where p.tenant_id=${table}.tenant_id)`;
  await db.unsafe(`
    create table d1_writer_principals (login_oid oid primary key,tenant_id text not null);
    alter table d1_writer_principals enable row level security;
    alter table d1_writer_principals force row level security;
    create policy d1_writer_self on d1_writer_principals for select to ${role}
      using (login_oid=session_user::regrole::oid);
    grant usage on schema public to ${role};
    grant select(login_oid,tenant_id) on d1_writer_principals to ${role};
    grant select(tenant_id,claim_id),update(principal_id,revoked_at) on d1_assignments to ${role};
    grant select(id,tenant_id),update(access_tenant_id) on d1_cases to ${role};
    create policy d1_assignment_writer_read on d1_assignments for select to ${role}
      using (${scope('d1_assignments')});
    create policy d1_assignment_writer_update on d1_assignments for update to ${role}
      using (${scope('d1_assignments')}) with check (${scope('d1_assignments')});
    create policy d1_case_writer_read on d1_cases for select to ${role}
      using (${scope('d1_cases')});
    create policy d1_case_writer_update on d1_cases for update to ${role}
      using (${scope('d1_cases')}) with check (${scope('d1_cases')});
  `);
}
