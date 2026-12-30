import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { privacyOwner } from '../src/release-privacy-owner-pins';
import { quoteIdentifier } from './rls-test-connection';

// PostgreSQL renders the scoped 0134 USING predicate identically for both lock policies.
export const privacyOwnerLockPolicies = [
  { name: 'privacy_owner_lock', permissive: 'PERMISSIVE' },
  { name: 'privacy_owner_lock_only', permissive: 'RESTRICTIVE' },
].map(policy => ({
  ...policy,
  cmd: 'UPDATE',
  roles: [privacyOwner],
  qual: "((EXISTS ( SELECT\n   FROM privacy_scope_rows s\n  WHERE ((s.tenant_id = ( SELECT current_setting('privacy.tenant'::text, true) AS current_setting)) AND (s.request_id = ( SELECT current_setting('privacy.request'::text, true) AS current_setting)) AND (s.table_name = 'legal_acceptances'::text) AND (s.row_key = ARRAY[legal_acceptances.id]) AND s.own))) AND (tenant_id = ( SELECT current_setting('privacy.tenant'::text, true) AS current_setting)))",
  with_check: 'false',
}));

export type Context = readonly [tenant?: string, actor?: string, role?: string];

export function restricted<T>(
  client: postgres.Sql,
  databaseRole: string,
  context: Context,
  run: (tx: postgres.TransactionSql) => Promise<T>
) {
  return client.begin(async tx => {
    await tx.unsafe(`set local role ${quoteIdentifier(databaseRole)}`);
    const [tenantId, actor, role] = context;
    if (tenantId !== undefined) {
      await tx`select set_config('app.current_access_tenant_id', ${tenantId}, true)`;
    }
    if (actor) await tx`select set_config('app.current_actor_id', ${actor}, true)`;
    if (role) await tx`select set_config('app.current_actor_role', ${role}, true)`;
    return run(tx);
  });
}

export async function provePrivacyOwnerLockOnly(
  admin: postgres.Sql,
  tenant: string,
  member: string
) {
  const requestId = 'wp13-acceptance-lock';
  const [acceptance] = await admin<{ id: string }[]>`
    select id from public.legal_acceptances
    where tenant_id = ${tenant} and subject_user_id = ${member}
  `;
  assert.ok(acceptance);
  await admin`
    insert into public.privacy_requests (id, tenant_id, user_id, kind, proof, opened_by)
    values (${requestId}, ${tenant}, ${member}, 'export', repeat('a', 64), 'fixture-opener')
  `;
  await admin`
    insert into public.privacy_scope_rows
      (tenant_id, request_id, table_name, row_key, action, own, key_column, parent_table)
    values (${tenant}, ${requestId}, 'legal_acceptances', array[${acceptance.id}]::text[],
      'keep', true, 'subject_user_id', 'user')
  `;

  await restricted(admin, privacyOwner, [], async tx => {
    await tx`set local row_security = on`;
    await tx`select set_config('privacy.tenant', ${tenant}, true),
      set_config('privacy.request', ${requestId}, true)`;
    const locked = await tx`
      select id from public.legal_acceptances where id = ${acceptance.id} for update
    `;
    assert.deepEqual([...locked], [acceptance]);
    await assert.rejects(
      tx.savepoint(async write => {
        await write`update public.legal_acceptances set id = ${randomUUID()} where id = ${acceptance.id}`;
      }),
      { code: '23514', message: 'WP-13: legal_acceptances is append-only' }
    );
    await assert.rejects(
      tx.savepoint(async write => {
        await write`delete from public.legal_acceptances where id = ${acceptance.id}`;
      }),
      { code: '42501' }
    );
    await assert.rejects(
      tx.savepoint(async write => {
        await write`truncate public.legal_acceptances`;
      }),
      { code: '42501' }
    );
  });
}
