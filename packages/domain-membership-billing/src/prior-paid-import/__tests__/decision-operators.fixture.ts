import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import type { TenantAuthority } from '../../../../database/src/tenant-authority';
import { commandAuthority, registeredCommandMatches } from './registered-authority.test-support';

import { openDisposableClient } from '../../../../database/src/disposable-client';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';
import { insert } from '../../../../database/test/sponsor-seed.test-support';
import type { CommandFixture, Tx } from './commands.fixture';
import { installDecisionCommands } from './decision-commands.test-support';

assert.ok(process.env.VITEST, 'B2a operators require the test runner');
export type DecisionOperator = {
  client: postgres.Sql;
  login: string;
  actor: string;
  token: string;
  assignment: string;
  authority: TenantAuthority;
};

export async function withDecisionOperator(
  f: CommandFixture,
  work: (operator: DecisionOperator) => Promise<void>
) {
  await installDecisionCommands(f.db, f.owner);
  const login = 'b2a_decider_' + randomUUID().replaceAll('-', '').slice(0, 12);
  const actor = randomUUID();
  const token = randomUUID();
  const assignment = randomUUID();
  const password = randomUUID();
  const [location] =
    await f.db`select current_database() as database,inet_server_addr()::text as host,inet_server_port() as port`;
  await f.db.unsafe(
    `create role ${quoteIdentifier(login)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
  );
  let client: postgres.Sql | undefined;
  try {
    await f.db`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt")
      values (${actor},${f.tenant},'Synthetic administrator',${actor + '@example.test'},true,'tenant_admin',now(),now())`;
    const [list] = await f.db`select * from public.membership_import_lists where id=${f.list}`;
    await insert(f.db, 'membership_import_assignments', {
      id: assignment,
      tenant_id: f.tenant,
      legal_entity_id: list.legal_entity_id,
      staff_user_id: actor,
      capacity: 'decision',
      source_key: list.source_key,
      approved_by: list.submitted_by,
      evidence_ref: 'delegation:' + randomUUID(),
      valid_from: '2020-01-01T00:00:00Z',
      valid_until: '2099-01-01T00:00:00Z',
    });
    await f.db`insert into b2a.principals values (${login},${actor},${f.tenant},'tenant_admin',${token},now()+interval '1 day')`;
    await f.db`grant usage on schema b2a to ${f.db(login)}`;
    await f.db`grant execute on function b2a.approve_list(text,text,text,text,text,text),b2a.reject_list(text,text,text,text,text,text,text) to ${f.db(login)}`;
    await f.db`grant execute on function b2a.prepare(text[],text[],text[]) to ${f.db(login)}`;
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = '/' + location.database;
    url.username = login;
    url.password = password;
    client = openDisposableClient(url.toString(), { applicationName: 'b2a_list_decision', max: 4 });
    await work({
      client,
      login,
      actor,
      token,
      assignment,
      authority: commandAuthority(f.tenant, actor, 'tenant_admin'),
    });
  } finally {
    await client?.end({ timeout: 2 });
    await f.db.unsafe(`drop owned by ${quoteIdentifier(login)}`);
    await f.db.unsafe(`drop role ${quoteIdentifier(login)}`);
  }
}

export async function seedAddressMapping(f: CommandFixture) {
  await f.db`insert into b2a.address_mappings
    select r.list_id,r.id,r.tenant_id,r.legal_entity_id,l.digest,r.member_user_id,l.upload_key,l.upload_fingerprint,
      l.canonicalization_version,'synthetic-address-v1','synthetic-approved-source-v1',l.verified_by,now(),false
    from public.membership_import_rows r join public.membership_import_lists l on l.id=r.list_id where r.id=${f.row}`;
  await f.db`insert into b2a.admitted_address_versions select * from b2a.address_mappings where import_row_id=${f.row}`;
}
export function withDecisionLocks<T>(
  f: CommandFixture,
  o: DecisionOperator,
  work: (tx: Tx) => Promise<T>
) {
  return o.client.begin(async tx => {
    await tx`set local statement_timeout='8s'`;
    const [{ prepared }] =
      await tx`select b2a.prepare(${tx.array([o.assignment])}::text[],${tx.array([f.list])}::text[],'{}'::text[]) as prepared`;
    assert.equal(prepared.ok, true, 'trusted transaction decision preparation');
    return work(tx);
  });
}
export async function decide(
  f: CommandFixture,
  o: DecisionOperator,
  tx: Tx,
  approved = true,
  key = 'decision'
) {
  if (!registeredCommandMatches(o.authority, f.tenant, o.actor, 'tenant_admin'))
    return { ok: false, code: 'forbidden' };
  const [{ digest }] = approved
    ? await tx`select encode(sha256(convert_to(jsonb_build_array(${o.actor}::text,${f.tenant}::text,${f.list}::text,true)::text,'UTF8')),'hex') as digest`
    : await tx`select encode(sha256(convert_to(jsonb_build_array(${o.actor}::text,${f.tenant}::text,${f.list}::text,false,'source_rejected'::text)::text,'UTF8')),'hex') as digest`;
  const [{ result }] = approved
    ? await tx`select b2a.approve_list(${o.actor},${f.tenant},${o.token},${f.list},${key},${digest}) as result`
    : await tx`select b2a.reject_list(${o.actor},${f.tenant},${o.token},${f.list},'source_rejected',${key},${digest}) as result`;
  return result as { ok: boolean; code?: string; status?: string; commandId?: string };
}
