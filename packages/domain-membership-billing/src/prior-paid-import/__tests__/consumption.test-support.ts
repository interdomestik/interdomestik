import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TenantAuthority } from '../../../../database/src/tenant-authority';
import { openDisposableClient } from '../../../../database/src/disposable-client';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';
import { insert } from '../../../../database/test/sponsor-seed.test-support';
import { recordSource, withSourceRecorder } from './source-recorder.test-support';
import type { CommandFixture, Sql, Tx } from './commands.fixture';
import { commandAuthority, registeredCommandMatches } from './registered-authority.test-support';

assert.ok(process.env.VITEST, 'B2a consumption requires the test runner');

export type ConsumptionReader = {
  client: Sql;
  login: string;
  actor: string;
  token: string;
  period: string;
  authority: TenantAuthority;
};

export async function withConsumptionReader(
  f: CommandFixture,
  work: (reader: ConsumptionReader) => Promise<void>,
  options: { reuseSchema?: boolean; seedBinding?: boolean } = {}
) {
  const login = 'b2a_reader_' + randomUUID().replaceAll('-', '').slice(0, 12);
  const password = randomUUID();
  const token = randomUUID();
  const period = randomUUID();
  const actor = String(f.subject.member_user_id);
  const [{ database }] = await f.db`select current_database() as database`;
  const [{ role }] =
    await f.db`select role from public."user" where id=${actor} and tenant_id=${f.tenant}`;
  assert.equal(role, 'member');
  await f.db.unsafe(
    `create role ${quoteIdentifier(login)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
  );
  let client: Sql | undefined;
  try {
    if (!options.reuseSchema) await installConsumption(f.db, f.owner);
    await f.db`insert into b2a.principals values (${login},${actor},${f.tenant},'member',${token},clock_timestamp()+interval '1 day')`;
    if (options.seedBinding !== false)
      await f.db`insert into b2a.consumption_bindings values (${period},${f.tenant},${f.list},${f.row},${actor})`;
    await f.db`grant usage on schema b2a to ${f.db(login)}`;
    await f.db`grant execute on function b2a.prepare_reader(text[],text[]),b2a.read_eligible(text,text,text,text),b2a.bind_eligible(text,text,text,text,text) to ${f.db(login)}`;
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = '/' + database;
    url.username = login;
    url.password = password;
    client = openDisposableClient(url.toString(), { applicationName: 'b2a_consumption', max: 3 });
    await work({
      client,
      login,
      actor,
      token,
      period,
      authority: commandAuthority(f.tenant, actor, 'member'),
    });
  } finally {
    await client?.end({ timeout: 2 });
    await f.db.unsafe(`drop owned by ${quoteIdentifier(login)}`);
    await f.db.unsafe(`drop role ${quoteIdentifier(login)}`);
  }
}

async function installConsumption(db: Sql, owner: string) {
  await db.begin(tx =>
    tx.unsafe(`
    create table b2a.consumption_bindings(period_id text primary key,tenant_id text not null,list_id text not null,
      import_row_id text not null,member_user_id text not null,
      foreign key(tenant_id,member_user_id) references public."user"(tenant_id,id));
    alter table b2a.consumption_bindings enable row level security;
    alter table b2a.consumption_bindings force row level security;
    revoke all on b2a.consumption_bindings from public;
    create policy b2a_reader_owned on b2a.consumption_bindings to ${quoteIdentifier(owner)} using(true);
    grant select(period_id,tenant_id,list_id,import_row_id,member_user_id) on b2a.consumption_bindings to ${quoteIdentifier(owner)};
    grant insert(period_id,tenant_id,list_id,import_row_id,member_user_id) on b2a.consumption_bindings to ${quoteIdentifier(owner)};
    create function b2a.consumption_row_eligible(p_tenant text,p_list text,p_row text,p_member text) returns boolean
      language sql volatile security invoker set search_path=pg_catalog as $$
      select exists(
        select from b2a.row_versions rv
        join public.membership_import_lists l on (l.tenant_id,l.legal_entity_id,l.id,l.origin,l.digest)=
          (rv.tenant_id,rv.legal_entity_id,rv.list_id,rv.origin,rv.list_digest)
        join public.membership_prior_paid_list_revisions approved on
          (approved.tenant_id,approved.legal_entity_id,approved.list_id,approved.origin,approved.digest,approved.revision)=
          (rv.tenant_id,rv.legal_entity_id,rv.list_id,rv.origin,rv.list_digest,rv.list_revision)
        join b2a.finance_versions fv on
          (fv.tenant_id,fv.legal_entity_id,fv.list_id,fv.import_row_id,fv.finance_verification_id,fv.revision)=
          (rv.tenant_id,rv.legal_entity_id,rv.list_id,rv.import_row_id,rv.finance_verification_id,rv.finance_revision)
        join b2a.sources source on source.handle=fv.source_handle
        join public.membership_import_rows row_source on
          (row_source.tenant_id,row_source.legal_entity_id,row_source.list_id,row_source.id,row_source.member_user_id)=
          (rv.tenant_id,rv.legal_entity_id,rv.list_id,rv.import_row_id,rv.member_user_id)
        where rv.tenant_id=p_tenant and rv.list_id=p_list and rv.import_row_id=p_row
          and rv.member_user_id=p_member and rv.origin='prior_paid_individual'
          and rv.row_revision=1 and fv.revision=1 and approved.revision=1
          and exists(select from b2a.finance_designations d where d.id=fv.designation_id and d.revision=fv.designation_revision and d.actor_id=fv.verifier_id)
          and exists(select from b2a.address_mappings m join b2a.admitted_address_versions admitted using(tenant_id,list_id,import_row_id)
            where m.tenant_id=p_tenant and m.list_id=p_list and m.import_row_id=p_row and not m.withdrawn and to_jsonb(m)=to_jsonb(admitted))
          and l.decision='approved' and l.decided_by=approved.actor_user_id and l.decided_at=approved.occurred_at
          and l.decided_digest=approved.digest and l.digest=approved.digest
          and row_source.identity_released_at is null and row_source.fulfillment_state='pending'
          and (fv.member_user_id,fv.source_paid_through,fv.evidence_ref,fv.evidence_class,fv.list_digest)=
            (rv.member_user_id,rv.source_paid_through,rv.evidence_ref,rv.evidence_class,rv.list_digest)
          and (source.tenant_id,source.legal_entity_id,source.list_id,source.origin,source.import_row_id,
            source.member_user_id,source.member_verified_at,source.evidence_class,source.evidence_ref,
            source.source_paid_through,source.list_digest,source.object_version,source.content_digest,
            source.recorder_id,source.recorder_authority,source.recorded_at)=
            (fv.tenant_id,fv.legal_entity_id,fv.list_id,fv.origin,fv.import_row_id,
            fv.member_user_id,fv.member_verified_at,fv.evidence_class,fv.evidence_ref,
            fv.source_paid_through,fv.list_digest,fv.object_version,fv.content_digest,
            fv.recorder_id,fv.recorder_authority,fv.source_recorded_at)
          and source.state='available' and source.target_kind='individual_source' and source.target_id=l.source_key
          and rv.source_paid_through>=(clock_timestamp() at time zone 'Europe/Skopje')::date
          and not exists(select from public.membership_prior_paid_list_revisions t where t.tenant_id=rv.tenant_id and t.list_id=rv.list_id and t.revision=2)
          and not exists(select from b2a.row_versions t where t.tenant_id=rv.tenant_id and t.list_id=rv.list_id and t.import_row_id=rv.import_row_id and t.row_revision=2)
          and not exists(select from b2a.finance_versions t where t.tenant_id=fv.tenant_id and t.list_id=fv.list_id and t.import_row_id=fv.import_row_id and t.revision=2)
      );
    $$;
    alter function b2a.consumption_row_eligible(text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.consumption_row_eligible(text,text,text,text) from public;
    create function b2a.read_eligible(p_actor text,p_tenant text,p_token text,p_period text) returns jsonb
      language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare principal b2a.principals; binding b2a.consumption_bindings; eligible boolean;
    begin
      if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      principal=b2a.principal(p_actor,p_tenant,p_token);
      if principal.actor_id is null or principal.role_name<>'member' then return '{"ok":false,"code":"forbidden"}'; end if;
      select period_id,tenant_id,list_id,import_row_id,member_user_id into binding from b2a.consumption_bindings
        where period_id=p_period and tenant_id=principal.tenant_id and member_user_id=principal.actor_id;
      if binding.period_id is null then return '{"ok":true,"eligible":false}'; end if;
      if not b2a.has_lock(b2a.root_key(binding.tenant_id,binding.list_id),'ShareLock')
        or not b2a.has_lock('["wp07:eligibility:period",'||to_json(binding.tenant_id)::text||','||to_json(binding.period_id)::text||']','ShareLock') then
        return '{"ok":false,"code":"forbidden"}'; end if;
      eligible=b2a.consumption_row_eligible(binding.tenant_id,binding.list_id,binding.import_row_id,binding.member_user_id);
      return jsonb_build_object('ok',true,'eligible',eligible);
    exception when others then return '{"ok":false,"code":"invalid"}'; end $$;
    create function b2a.bind_eligible(p_actor text,p_tenant text,p_token text,p_period text,p_row text) returns jsonb
      language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare principal b2a.principals; root_id text; existing b2a.consumption_bindings;
    begin
      if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      principal=b2a.principal(p_actor,p_tenant,p_token);
      if principal.actor_id is null or principal.role_name<>'member' then return '{"ok":false,"code":"forbidden"}'; end if;
      if p_period is null or p_period !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
        return '{"ok":false,"code":"invalid"}'; end if;
      select list_id into root_id from b2a.row_versions where tenant_id=principal.tenant_id
        and import_row_id=p_row and member_user_id=principal.actor_id and row_revision=1;
      if root_id is null then return '{"ok":false,"code":"ineligible"}'; end if;
      if not b2a.has_lock(b2a.root_key(principal.tenant_id,root_id),'ShareLock')
        or not b2a.has_lock('["wp07:eligibility:period",'||to_json(principal.tenant_id)::text||','||to_json(p_period)::text||']','ShareLock') then
        return '{"ok":false,"code":"forbidden"}'; end if;
      if not b2a.consumption_row_eligible(principal.tenant_id,root_id,p_row,principal.actor_id) then
        return '{"ok":false,"code":"ineligible"}'; end if;
      insert into b2a.consumption_bindings(period_id,tenant_id,list_id,import_row_id,member_user_id)
        values(p_period,principal.tenant_id,root_id,p_row,principal.actor_id) on conflict(period_id) do nothing;
      select period_id,tenant_id,list_id,import_row_id,member_user_id into existing from b2a.consumption_bindings where period_id=p_period;
      if (existing.tenant_id,existing.list_id,existing.import_row_id,existing.member_user_id)
        is distinct from (principal.tenant_id,root_id,p_row,principal.actor_id) then return '{"ok":false,"code":"conflict"}'; end if;
      return '{"ok":true,"eligible":true}';
    exception when others then return '{"ok":false,"code":"invalid"}'; end $$;
    alter function b2a.bind_eligible(text,text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.bind_eligible(text,text,text,text,text) from public;
    alter function b2a.read_eligible(text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.read_eligible(text,text,text,text) from public;
  `)
  );
}

export async function prepareConsumption(
  f: CommandFixture,
  r: ConsumptionReader,
  tx: Tx,
  period = r.period,
  root = f.list
) {
  const [{ prepared }] =
    await tx`select b2a.prepare_reader(${tx.array([root])}::text[],${tx.array([period])}::text[]) as prepared`;
  return prepared as { ok: boolean; code?: string };
}

export async function readConsumption(
  f: CommandFixture,
  r: ConsumptionReader,
  tx: Tx,
  period = r.period
) {
  if (!registeredCommandMatches(r.authority, f.tenant, r.actor, 'member'))
    return { ok: false, code: 'forbidden' };
  const [{ result }] =
    await tx`select b2a.read_eligible(${r.actor},${f.tenant},${r.token},${period}) as result`;
  return result as { ok: boolean; eligible?: boolean; code?: string };
}

export async function bindConsumption(f: CommandFixture, r: ConsumptionReader, tx: Tx) {
  if (!registeredCommandMatches(r.authority, f.tenant, r.actor, 'member'))
    return { ok: false, code: 'forbidden' };
  const [{ result }] =
    await tx`select b2a.bind_eligible(${r.actor},${f.tenant},${r.token},${r.period},${f.row}) as result`;
  return result as { ok: boolean; eligible?: boolean; code?: string };
}

export async function twoRowConsumptionSource(
  f: CommandFixture
): Promise<[CommandFixture, CommandFixture]> {
  const list = randomUUID();
  const rows = [randomUUID(), randomUUID()];
  const members = [randomUUID(), randomUUID()];
  const handles = [randomUUID(), randomUUID()];
  const [original] =
    await f.db`select legal_entity_id,submitted_by,verified_by from public.membership_import_lists where id=${f.list}`;
  await f.db.begin(async tx => {
    for (const member of members) {
      await tx`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt")
        values(${member},${f.tenant},'Synthetic two-row member',${member + '@example.test'},true,'member',now(),now())`;
    }
    await insert(tx, 'membership_import_lists', {
      id: list,
      tenant_id: f.tenant,
      legal_entity_id: original.legal_entity_id,
      origin: 'prior_paid_individual',
      source_key: 'b1-fixture',
      upload_key: list,
      upload_position: 1,
      upload_list_count: 1,
      upload_fingerprint: 'd'.repeat(64),
      template_version: 'b2a-v1',
      canonicalization_version: 'b2a-v1',
      digest: 'e'.repeat(64),
      row_count: 2,
      submitted_by: original.submitted_by,
      submitted_at: '2026-12-01T00:00:00Z',
      verified_by: original.verified_by,
      verified_at: '2026-12-01T00:00:00Z',
    });
    for (const [index, row] of rows.entries()) {
      await insert(tx, 'membership_import_rows', {
        id: row,
        tenant_id: f.tenant,
        legal_entity_id: original.legal_entity_id,
        list_id: list,
        origin: 'prior_paid_individual',
        source_row: index + 1,
        member_user_id: members[index],
        member_verified_at: '2026-12-01T00:00:00Z',
        evidence_class: 'invoice',
        evidence_ref: 'invoice:' + randomUUID(),
        source_paid_through: '2041-01-01',
      });
    }
  });
  await withSourceRecorder(
    f.db,
    f.tenant,
    original.legal_entity_id,
    { kind: 'individual_source', id: 'b1-fixture' },
    original.submitted_by,
    async recorder => {
      for (const [index, row] of rows.entries()) {
        const recorded = await recordSource(
          recorder,
          row,
          handles[index],
          'two-row-object-' + index
        );
        assert.equal(
          recorded.ok,
          true,
          'the authenticated recorder must establish each exact row source'
        );
      }
    }
  );
  const contexts: CommandFixture[] = [];
  for (const [index, row] of rows.entries()) {
    const [source] =
      await f.db`select to_jsonb(s) as subject from b2a.sources s where handle=${handles[index]}`;
    contexts.push({ ...f, list, row, handle: handles[index], subject: source.subject });
  }
  return [contexts[0], contexts[1]];
}
