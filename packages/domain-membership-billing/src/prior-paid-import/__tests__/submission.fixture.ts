import assert from 'node:assert/strict';
import type { TenantAuthority } from '../../../../database/src/tenant-authority';
import { commandAuthority, registeredCommandMatches } from './registered-authority.test-support';
import { createHash, randomUUID } from 'node:crypto';
import { openDisposableClient } from '../../../../database/src/disposable-client';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';
import { insert } from '../../../../database/test/sponsor-seed.test-support';
import type { CommandFixture, Sql, Tx } from './commands.fixture';
import { withDecisionOperator, type DecisionOperator } from './decision-operators.fixture';
import { installSubmissionCommands } from './submission-commands.test-support';

assert.ok(process.env.VITEST, 'B2a submission fixture requires the test runner');
export type SubmissionFixture = {
  client: Sql;
  login: string;
  actor: string;
  token: string;
  authority: TenantAuthority;
  handle: string;
  upload: string;
  assignments: string[];
  lists: string[];
  rows: string[];
};
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export async function withSubmissionFixture(
  f: CommandFixture,
  work: (receipt: SubmissionFixture, decider: DecisionOperator) => Promise<void>,
  company = false
) {
  await withDecisionOperator(f, async decider => {
    await installSubmissionCommands(f.db, f.owner);
    const login = 'b2a_import_' + randomUUID().replaceAll('-', '').slice(0, 12);
    const actor = randomUUID();
    const token = randomUUID();
    const password = randomUUID();
    await f.db.unsafe(
      `create role ${quoteIdentifier(login)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
    );
    let client: Sql | undefined;
    try {
      await f.db`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt")
        values(${actor},${f.tenant},'Synthetic importer',${actor + '@example.test'},true,'staff',now(),now())`;
      await f.db`insert into b2a.principals values(${login},${actor},${f.tenant},'staff',${token},now()+interval '1 day')`;
      await f.db`grant usage on schema b2a to ${f.db(login)}`;
      await f.db`grant execute on function b2a.prepare(text[],text[],text[]),b2a.submit_list(text,text,text,text,text,text) to ${f.db(login)}`;
      const [{ database }] = await f.db`select current_database() database`;
      const url = new URL(process.env.DATABASE_URL!);
      url.pathname = '/' + database;
      url.username = login;
      url.password = password;
      client = openDisposableClient(url.toString(), {
        applicationName: 'b2a_import_proof',
        max: 4,
      });
      const handle = randomUUID();
      const upload = randomUUID();
      const assignments: string[] = [];
      const lists: string[] = [];
      const rows: string[] = [];
      const [source] =
        await f.db`select legal_entity_id,submitted_by from public.membership_import_lists where id=${f.list}`;
      const entity = String(source.legal_entity_id);
      const recorder = String(source.submitted_by);
      let sponsor: string | null = null;
      let term: string | null = null;
      let year: string | null = null;
      if (company) {
        sponsor = randomUUID();
        term = randomUUID();
        year = randomUUID();
        const branch = randomUUID();
        const lead = randomUUID();
        const plan = randomUUID();
        await insert(f.db, 'branches', {
          id: branch,
          tenant_id: f.tenant,
          name: 'Synthetic branch',
          slug: branch,
        });
        await insert(f.db, 'member_leads', {
          id: lead,
          tenant_id: f.tenant,
          branch_id: branch,
          agent_id: recorder,
          first_name: 'Synthetic',
          last_name: 'Company',
          email: lead + '@example.test',
          phone: '000000',
          lead_kind: 'company',
          company_name: 'Synthetic company',
          consent_notice_version: 'synthetic-v1',
          consent_captured_at: '2026-12-01T00:00:00Z',
          consent_captured_by: recorder,
          capture_channel: 'agent_assisted',
          updated_at: '2026-12-01T00:00:00Z',
        });
        await insert(f.db, 'sponsors', {
          id: sponsor,
          tenant_id: f.tenant,
          branch_id: branch,
          source_lead_id: lead,
          legal_name: 'Synthetic company',
          billing_contact_name: 'B2A_PRIVATE_SENTINEL',
          billing_contact_email: 'company@example.test',
          created_by: recorder,
        });
        await insert(f.db, 'membership_plans', {
          id: plan,
          tenant_id: f.tenant,
          name: 'Synthetic',
          tier: 'standard',
          price: '100.00',
          updated_at: '2026-12-01T00:00:00Z',
        });
        await insert(f.db, 'sponsor_terms', {
          id: term,
          tenant_id: f.tenant,
          sponsor_id: sponsor,
          term_start: '2040-01-01T00:00:00Z',
          term_end: '2041-01-01T00:00:00Z',
          legal_entity_id: entity,
          plan_key: plan,
          plan_id: 'standard',
          created_by: recorder,
        });
        await f.db`insert into public.sponsor_contract_years
        (id,tenant_id,legal_entity_id,sponsor_id,term_id,agreement_key,starts_on,ends_before,fee_model,fee_minor,
          currency,benefits,signed_ceiling,current_limit,signed_evidence_ref,verified_by,verified_at)
        values(${year},${f.tenant},${entity},${sponsor},${term},'synthetic-agreement','2040-01-01','2041-01-01',
          'fixed_fee',10000,'EUR','{}',500,500,${'agreement:' + randomUUID()},${recorder},now())`;
      }
      await f.db`insert into b2a.preview_receipts values(${handle},${f.tenant},${upload},${hash(upload)},2,
      'b2a-v1','b2a-v1',${recorder},'approved-source-v1',true,false)`;
      for (let position = 1; position <= 2; position += 1) {
        const list = randomUUID();
        const row = randomUUID();
        const member = randomUUID();
        await f.db`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt") values (${member},${f.tenant},'Synthetic member',${member + '@example.test'},true,'member',now(),now())`;
        const assignment = randomUUID();
        const sourceKey = 'synthetic-source-' + position;
        await insert(f.db, 'membership_import_assignments', {
          id: assignment,
          tenant_id: f.tenant,
          legal_entity_id: entity,
          staff_user_id: actor,
          capacity: 'import',
          source_key: company ? null : sourceKey,
          sponsor_id: sponsor,
          approved_by: recorder,
          evidence_ref: 'assignment:' + randomUUID(),
          valid_from: '2020-01-01T00:00:00Z',
          valid_until: '2099-01-01T00:00:00Z',
        });
        await f.db`insert into b2a.preview_lists values(${handle},${list},${f.tenant},${entity},
        ${company ? 'prior_paid_company' : 'prior_paid_individual'},${company ? null : sourceKey},${sponsor},${term},${year},null,
        ${position},1,${hash(list)},'synthetic-template-v1',${assignment})`;
        await f.db`insert into b2a.preview_rows values(${handle},${row},${list},1,${member},now(),
        'invoice',${'invoice:' + randomUUID()},'2040-12-31',${company ? randomUUID() : null},${company ? position : null},${company ? 500 : null})`;
        await f.db`insert into b2a.address_mappings values(${list},${row},${f.tenant},${entity},${hash(list)},${member},
        ${upload},${hash(upload)},'b2a-v1','confirmed-address-v1','approved-source-v1',${recorder},now(),false)`;
        assignments.push(assignment);
        lists.push(list);
        rows.push(row);
      }
      await work(
        {
          client,
          login,
          actor,
          token,
          authority: commandAuthority(f.tenant, actor, 'staff'),
          handle,
          upload,
          assignments,
          lists,
          rows,
        },
        decider
      );
    } finally {
      await client?.end({ timeout: 2 });
      await f.db.unsafe(`drop owned by ${quoteIdentifier(login)}`);
      await f.db.unsafe(`drop role ${quoteIdentifier(login)}`);
    }
  });
}

export function withSubmissionLocks<T>(
  _f: CommandFixture,
  s: SubmissionFixture,
  work: (tx: Tx) => Promise<T>
) {
  return s.client.begin(async tx => {
    await tx`set local statement_timeout='8s'`;
    const [{ prepared }] =
      await tx`select b2a.prepare(${tx.array(s.assignments)}::text[],${tx.array(s.lists)}::text[],'{}'::text[]) prepared`;
    assert.equal(prepared.ok, true, 'submission lock preparation was refused');
    return work(tx);
  });
}
export async function submit(
  f: CommandFixture,
  s: SubmissionFixture,
  tx: Tx,
  key = 'submit',
  patch: Partial<Record<'actor' | 'tenant' | 'token' | 'handle' | 'digest', string | null>> = {}
) {
  const value = (name: keyof typeof patch, fallback: string) =>
    Object.hasOwn(patch, name) ? patch[name]! : fallback;
  const actor = value('actor', s.actor),
    tenant = value('tenant', f.tenant),
    handle = value('handle', s.handle);
  if (
    actor === null ||
    tenant === null ||
    !registeredCommandMatches(s.authority, tenant, actor, 'staff')
  )
    return { ok: false, code: 'forbidden' };
  const [{ digest }] =
    await tx`select encode(sha256(convert_to(jsonb_build_array(${actor}::text,${tenant}::text,${handle}::text)::text,'UTF8')),'hex') as digest`;
  const [{ result }] =
    await tx`select b2a.submit_list(${actor},${tenant},${value('token', s.token)},${handle},${key},${value('digest', digest)}) as result`;
  return result as { ok: boolean; code?: string; status?: string; commandId?: string };
}
