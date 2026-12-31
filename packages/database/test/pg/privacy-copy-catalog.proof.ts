import assert from 'node:assert/strict';
import {
  privacyCapabilityRoles,
  privacyOwner,
  privacyOwnerRoutines,
} from '../../src/release-privacy-owner-pins';
import { compareNames } from '../e2e-runtime-role-inbound-acl.fixture';
import { productRights } from './privacy-copy-catalog.grants';
import type { ScratchClient } from './scratch-database';

const lookup = 'interdomestik_privacy_lookup';
const approver = 'interdomestik_privacy_approver';
const operator = 'interdomestik_privacy_operator';
const requests = 'privacy_requests';
const confirmations = 'privacy_confirmations';
const keys = 'tenant_id request_id scope_run kind item_key digest'.split(' ');
const newColumns =
  'state approved_by approved_at expires_at approved_scope_run approved_digest export_audit_id roles_checked_binding'.split(
    ' '
  );
const capabilities = [...privacyCapabilityRoles];

export async function copyCatalog(sql: ScratchClient) {
  const grants = await sql<
    { role: string; tab: string; col: string; privilege: string; grantable: boolean }[]
  >`
    with relations as (
      select c.oid, c.relname, c.relacl, c.relowner, c.relkind
      from pg_class c where c.relnamespace = 'public'::regnamespace
        and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    ), acl as (
      select c.relname, ''::name as col, a.*
      from relations c cross join lateral aclexplode(c.relacl) a
      where a.grantee <> c.relowner
      union all
      select c.relname, col.attname, a.*
      from relations c join pg_attribute col on col.attrelid = c.oid
      cross join lateral aclexplode(col.attacl) a
      where col.attnum > 0 and not col.attisdropped and a.grantee <> c.relowner
    )
    select coalesce(r.rolname::text, 'PUBLIC') as role, a.relname::text as tab,
      a.col::text, a.privilege_type as privilege, a.is_grantable as grantable
    from acl a left join pg_roles r on r.oid = a.grantee
    where r.rolname = any (${capabilities}::name[])
       or a.relname in ('privacy_requests', 'privacy_confirmations')
    order by 1, 2, 3, 4, 5`;
  const policies = await sql<
    {
      tab: string;
      name: string;
      cmd: string;
      permissive: boolean;
      roles: string[];
      using: string | null;
      check: string | null;
    }[]
  >`
    select c.relname::text as tab, p.polname::text as name, p.polcmd::text as cmd,
      p.polpermissive as permissive, array(select coalesce(r.rolname::text, 'PUBLIC')
        from unnest(p.polroles) member(oid) left join pg_roles r using (oid) order by 1) as roles,
      pg_get_expr(p.polqual, p.polrelid) as "using", pg_get_expr(p.polwithcheck, p.polrelid) as "check"
    from pg_policy p join pg_class c on c.oid = p.polrelid
    where c.relnamespace = 'public'::regnamespace and (left(c.relname, 8) = 'privacy_'
      or exists (select from pg_roles r where r.oid = any (p.polroles) and r.rolname = any (${capabilities}::name[])))
    order by 1, 2`;
  const memberships = await sql`
    select capability.rolname::text as role, member.rolname::text as member,
      grantor.rolname::text as grantor, m.admin_option, m.inherit_option, m.set_option
    from pg_auth_members m join pg_roles capability on capability.oid = m.roleid
    join pg_roles member on member.oid = m.member join pg_roles grantor on grantor.oid = m.grantor
    where capability.rolname = any (${capabilities}::name[]) or member.rolname = any (${capabilities}::name[])
    order by 1, 2, 3`;
  const roles = await sql`
    select rolname::text as name, rolcanlogin, rolinherit, rolbypassrls, rolsuper, rolcreaterole,
      rolcreatedb, rolreplication, has_schema_privilege(oid, 'public', 'CREATE') as schema_create
    from pg_roles where rolname = any (${capabilities}::name[]) or rolname = 'interdomestik_privacy_files'
    order by name`;
  const owners = await sql<{ tab: string; owner: string; enabled: boolean; forced: boolean }[]>`
    select relname::text as tab, pg_get_userbyid(relowner)::text as owner,
      relrowsecurity as enabled, relforcerowsecurity as forced
    from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and left(relname, 8) = 'privacy_'
    order by 1`;
  const routines = await sql<
    { signature: string; owner: string; executors: string[]; hash: string }[]
  >`
    select 'public.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as signature,
      pg_get_userbyid(p.proowner)::text as owner, array(select coalesce(r.rolname::text, 'PUBLIC')
        from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        left join pg_roles r on r.oid = a.grantee where a.grantee <> p.proowner
          and a.privilege_type = 'EXECUTE' order by 1) as executors,
      md5(pg_get_functiondef(p.oid)) as hash
    from pg_proc p where p.pronamespace = 'public'::regnamespace and left(p.proname, 8) = 'privacy_'
    order by 1`;
  return {
    grants: [...grants],
    policies: [...policies],
    memberships: [...memberships],
    roles: [...roles],
    owners: [...owners],
    routines: [...routines],
  };
}

type Catalog = Awaited<ReturnType<typeof copyCatalog>>;
type Grant = Catalog['grants'][number];
const grant = (
  tab: string,
  col: string,
  privilege: string,
  role: string = privacyOwner
): Grant => ({ role, tab, col, privilege, grantable: false });
const serialize = (facts: readonly object[]) =>
  facts.map(row => JSON.stringify(row)).sort(compareNames);

function expectedGrants(before: readonly Grant[]) {
  const result = before.filter(
    ({ tab, col, role, privilege }) =>
      !(
        tab === requests &&
        !col &&
        (role === privacyOwner || role === lookup) &&
        (privilege === 'SELECT' || privilege === 'INSERT')
      )
  );
  const originalColumns =
    'id tenant_id user_id kind proof opened_by opened_at scope_run roles_checked_by roles_checked_at roles_found roles_checked_run'.split(
      ' '
    );
  for (const col of originalColumns) {
    result.push(
      grant(requests, col, 'SELECT'),
      grant(requests, col, 'INSERT'),
      grant(requests, col, 'SELECT', lookup)
    );
  }
  for (const col of newColumns)
    result.push(grant(requests, col, 'SELECT'), grant(requests, col, 'UPDATE'));
  for (const col of keys)
    result.push(grant(confirmations, col, 'SELECT'), grant(confirmations, col, 'INSERT'));
  result.push(grant(confirmations, '', 'DELETE'));
  for (const col of 'id tenant_id action entity_type entity_id metadata'.split(' '))
    result.push(grant('audit_log', col, 'INSERT'));
  for (const entry of productRights) {
    const [tab, columns, lock] = entry.split(' ');
    for (const col of columns.split(',')) result.push(grant(tab, col, 'SELECT'));
    result.push(grant(tab, lock, 'UPDATE'));
  }
  // 0135: the procedure follows the foreign key from a lead payment to its sale.
  result.push(grant('lead_payment_attempts', 'sale_id', 'SELECT'));
  return [...new Set(serialize(result))];
}

function provePolicies(before: Catalog['policies'], after: Catalog['policies']) {
  const originals = new Set(before.map(row => `${row.tab}.${row.name}`));
  assert.deepEqual(
    after.filter(row => originals.has(`${row.tab}.${row.name}`)),
    before
  );
  const added = after.filter(row => !originals.has(`${row.tab}.${row.name}`));
  const locks = new Set(productRights.map(entry => entry.split(' ')[0]));
  for (const policy of added) {
    const { tab, cmd, roles, using, check } = policy;
    assert.deepEqual(roles, [privacyOwner]);
    if (cmd === 'w') {
      assert.ok(locks.has(tab));
      assert.equal(check, 'false');
      assert.ok(using);
    } else if (tab === 'audit_log') {
      assert.ok(cmd === 'r' || cmd === 'a');
      assert.match(String(using ?? check), /privacy[.](export_executed|data_deletion_requested)/u);
      assert.match(String(using ?? check), /entity_id/u);
      assert.match(String(using ?? check), /entity_type/u);
      assert.match(String(using ?? check), /tenant_id/u);
    } else {
      assert.equal(tab, confirmations);
      assert.ok(['r', 'a', 'd'].includes(cmd));
    }
  }
  for (const tab of locks) {
    assert.deepEqual(
      added
        .filter(row => row.tab === tab && row.cmd === 'w')
        .map(row => row.permissive)
        .sort((left, right) => Number(left) - Number(right)),
      [false, true],
      `lock policy pair for ${tab}`
    );
  }
  const inserts = added.filter(row => row.tab === 'audit_log' && row.cmd === 'a');
  assert.deepEqual(
    inserts.map(row => row.permissive).sort((left, right) => Number(left) - Number(right)),
    [false, true]
  );
  assert.equal(inserts[0].check, inserts[1].check);
  assert.ok(added.some(row => row.tab === 'audit_log' && row.cmd === 'r' && !row.permissive));
  const commands = new Set(added.filter(row => row.tab === confirmations).map(row => row.cmd));
  assert.deepEqual(commands, new Set(['r', 'a', 'd']));
}

function proveRoutines(routines: Catalog['routines']) {
  const expected: Omit<Catalog['routines'][number], 'hash'>[] = privacyOwnerRoutines
    .filter(row => row.signature !== 'public.privacy_use_role_check(text)')
    .map(({ signature, owner, executors }) => ({
      signature,
      owner,
      executors: [...executors] as string[],
    }));
  for (const [signature, executors] of [
    ['public.privacy_approve(text, text, text, text[])', [approver]],
    ['public.privacy_export(text)', [operator]],
    ['public.privacy_record_role_check(text, integer, integer, text, uuid)', [approver]],
    ['public.privacy_use_role_check(text, integer, text)', []],
  ] as const)
    expected.push({ signature, owner: privacyOwner, executors: [...executors] });
  assert.deepEqual(
    serialize(routines.map(({ signature, owner, executors }) => ({ signature, owner, executors }))),
    serialize(expected)
  );
}

export function proveCopyCatalog(before: Catalog, after: Catalog) {
  assert.deepEqual(after.memberships, before.memberships);
  assert.deepEqual(after.roles, before.roles);
  assert.deepEqual(
    after.owners.filter(row => row.tab !== confirmations),
    before.owners
  );
  const owner = before.owners.find(row => row.tab === requests)?.owner;
  assert.ok(owner);
  assert.deepEqual(
    after.owners.find(row => row.tab === confirmations),
    { tab: confirmations, owner, enabled: true, forced: true }
  );
  assert.deepEqual(serialize(after.grants), expectedGrants(before.grants));
  provePolicies(before.policies, after.policies);
  proveRoutines(after.routines);
}

export async function proveInsertOnlyMapInstall(sql: ScratchClient) {
  const undo = new Error('Undo the 0133 catalogue preimage proof');
  await assert.rejects(
    sql.begin(async tx => {
      await tx`create role privacy_map_preimage_test nologin nosuperuser nobypassrls`;
      await tx`grant usage on schema public to privacy_map_preimage_test`;
      await tx`alter table public.privacy_map owner to privacy_map_preimage_test`;
      await tx`create policy test_map_insert on public.privacy_map for insert
      to privacy_map_preimage_test with check (true)`;
      await tx`set local role privacy_map_preimage_test`;
      await tx`set local row_security = on`;
      const inserted = await tx`insert into public.privacy_map
      (table_name, holds, action, readable, no_key, step, key_columns, entity_names, text_columns)
      values ('synthetic_preimage_proof', 'command', 'keep', false, false, 0, '{}', '{}', '{}')`;
      assert.equal(inserted.count, 1);
      const updated =
        await tx`update public.privacy_map set text_columns = array['roles_checked_binding']
      where table_name = 'privacy_requests'`;
      assert.equal(updated.count, 0);
      throw undo;
    }),
    error => error === undo
  );
}
