import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { runSequentially } from './in-order';

export async function proveFreshRuntimeLogin(
  sql: postgres.Sql,
  restricted: postgres.Sql,
  runtime: string
) {
  assert.deepEqual(
    [
      ...(await restricted`select session_user as session, current_user as role,
        current_setting('session_replication_role') as replication,
        concat(current_setting('app.current_tenant_id', true), current_setting('app.current_access_tenant_id', true),
          current_setting('app.user_role', true), current_setting('app.current_actor_id', true),
          current_setting('app.current_actor_role', true), current_setting('app.current_actor_branch_id', true)) as scope`),
    ],
    [{ session: runtime, role: runtime, replication: 'origin', scope: '' }]
  );
  const refused = [
    'truncate public.claim',
    'delete from public.claim where false',
    'delete from public.branches where false',
    'update public.claim set id = id where false',
    'update public.claim set tenant_id = tenant_id where false',
    'update public.subscriptions set user_id = user_id where false',
    'select billing_contact_email from public.sponsors',
    `select public.interdomestik_apply_runtime_grants('${runtime}')`,
  ];
  await runSequentially(refused, statement =>
    assert.rejects(restricted.unsafe(statement), { code: '42501' }, statement)
  );
  await sql`alter table public.claim add column future_b1_probe text`;
  await assert.rejects(restricted`update public.claim set future_b1_probe = null where false`, {
    code: '42501',
  });
  await sql`alter table public.claim drop column future_b1_probe`;
}
