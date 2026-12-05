import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { openDisposableClient } from '../../../../database/src/disposable-client';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';
import { withPeriodsFixture } from '../../../../database/test/wp07-membership-periods.fixture';
import { seedSubjects } from '../../../../database/test/wp07-membership-periods.rows';
import { insert } from '../../../../database/test/sponsor-seed.test-support';
import { installCommandSchema } from './command-schema.test-support';
import { installFinanceCommands } from './finance-commands.test-support';

assert.ok(process.env.VITEST, 'B2a commands require the test runner');
export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;
export type CommandFixture = {
  db: Sql;
  runtime: Sql;
  finance: Sql;
  operator: string;
  owner: string;
  actor: string;
  tenant: string;
  token: string;
  designation: string;
  list: string;
  row: string;
  handle: string;
  subject: Record<string, unknown>;
};

export async function withCommandFixture(work: (fixture: CommandFixture) => Promise<void>) {
  return withPeriodsFixture(async ({ db, runtime, scratchUrl }) => {
    const [{ version }] = await db`select current_setting('server_version_num')::int as version`;
    assert.ok(version >= 160000 && version < 170000, 'B2a requires PG16');
    const [{ count }] = await db`select count(*)::int as count from drizzle.__drizzle_migrations`;
    assert.equal(count, 121, 'all 121 real journal entries were applied');
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const owner = `b2a_owner_${suffix}`;
    const operator = `b2a_finance_${suffix}`;
    const password = randomUUID();
    const actor = randomUUID();
    const token = randomUUID();
    const designation = randomUUID();
    const handle = randomUUID();
    await db.unsafe(
      `create role ${quoteIdentifier(owner)} nologin noinherit nosuperuser nobypassrls nocreaterole nocreatedb`
    );
    let finance: Sql | undefined;
    try {
      await db.unsafe(
        `create role ${quoteIdentifier(operator)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
      );
      try {
        const { first } = await seedSubjects(db);
        const home = {
          tenant_id: first.tenant!,
          legal_entity_id: randomUUID(),
          list_id: randomUUID(),
          actor_user_id: first.member!,
        };
        await insert(db, 'legal_entities', {
          id: home.legal_entity_id,
          tenant_id: home.tenant_id,
          legal_name: 'B2a synthetic entity',
          country_code: 'MK',
          updated_at: '2026-12-01T00:00:00Z',
        });
        await db.begin(async tx => {
          await insert(tx, 'membership_import_lists', {
            id: home.list_id,
            tenant_id: home.tenant_id,
            legal_entity_id: home.legal_entity_id,
            origin: 'prior_paid_individual',
            source_key: 'b1-fixture',
            upload_key: home.list_id,
            upload_position: 1,
            upload_list_count: 1,
            upload_fingerprint: 'b'.repeat(64),
            template_version: 'b2a-v1',
            canonicalization_version: 'b2a-v1',
            digest: 'c'.repeat(64),
            row_count: 1,
            submitted_by: home.actor_user_id,
            submitted_at: '2026-12-01T00:00:00Z',
            verified_by: home.actor_user_id,
            verified_at: '2026-12-01T00:00:00Z',
          });
          await insert(tx, 'membership_import_rows', {
            id: randomUUID(),
            tenant_id: home.tenant_id,
            legal_entity_id: home.legal_entity_id,
            list_id: home.list_id,
            origin: 'prior_paid_individual',
            source_row: 1,
            member_user_id: home.actor_user_id,
            member_verified_at: '2026-12-01T00:00:00Z',
            evidence_class: 'invoice',
            evidence_ref: 'invoice:' + randomUUID(),
            source_paid_through: '2041-01-01',
          });
        });
        const tenant = String(home.tenant_id);
        const list = String(home.list_id);
        await db`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt")
          values (${actor},${tenant},'Synthetic Finance',${actor + '@example.test'},true,'staff',now(),now())`;
        const [row] = await db`select id from public.membership_import_rows where list_id=${list}`;
        await installCommandSchema(db, owner);
        await installFinanceCommands(db, owner);
        await db`insert into b2a.principals values (${operator},${actor},${tenant},'staff',${token},now()+interval '1 day')`;
        await db`insert into b2a.finance_designations values (${designation},${actor},${tenant},${String(home.legal_entity_id)},
          'individual_source','b1-fixture',${String(home.actor_user_id)},now()-interval '1 day',now()+interval '1 day',false)`;
        await db`insert into b2a.sources
          (tenant_id,legal_entity_id,list_id,origin,import_row_id,member_user_id,member_verified_at,evidence_class,evidence_ref,
          source_paid_through,list_digest,handle,object_version,content_digest,recorder_id,recorder_authority,recorded_at,target_kind,target_id)
          select r.tenant_id,r.legal_entity_id,r.list_id,r.origin,r.id,r.member_user_id,r.member_verified_at,r.evidence_class,r.evidence_ref,
            r.source_paid_through,l.digest,${handle},'synthetic-object-v1',${'a'.repeat(64)},l.submitted_by,'synthetic-recorder-v1',now(),
            'individual_source',l.source_key
          from public.membership_import_rows r join public.membership_import_lists l on l.id=r.list_id where r.id=${row.id}`;
        await db`grant usage on schema b2a to ${db(operator)}`;
        await db`grant execute on function b2a.verify_finance(text,text,text,text,text,text,text) to ${db(operator)}`;
        const url = new URL(scratchUrl);
        url.username = operator;
        url.password = password;
        finance = openDisposableClient(url.toString(), {
          applicationName: 'b2a_finance_proof',
          max: 4,
        });
        const [subject] =
          await db`select to_jsonb(s) as subject from b2a.sources s where handle=${handle}`;
        await work({
          db,
          runtime,
          finance,
          operator,
          owner,
          actor,
          tenant,
          token,
          designation,
          list,
          row: row.id,
          handle,
          subject: subject.subject,
        });
      } finally {
        await finance?.end({ timeout: 2 });
        await db.unsafe(`drop owned by ${quoteIdentifier(operator)}`);
        await db.unsafe(`drop role ${quoteIdentifier(operator)}`);
      }
    } finally {
      await db.unsafe(`drop owned by ${quoteIdentifier(owner)}`);
      await db.unsafe(`drop role ${quoteIdentifier(owner)}`);
    }
  });
}

export async function withCommandLocks<T>(f: CommandFixture, work: (tx: Tx) => Promise<T>) {
  return f.finance.begin(async tx => {
    await tx`set local statement_timeout='8s'`;
    await tx`select pg_advisory_xact_lock_shared(hashtextextended(${'authority:' + f.designation},0))`;
    const root = JSON.stringify(['wp07:eligibility:source', f.tenant, f.list]);
    await tx`select pg_advisory_xact_lock(hashtextextended(${root},0))`;
    return work(tx);
  });
}

export async function verify(
  f: CommandFixture,
  tx: Tx,
  key = 'one',
  patch: Partial<Record<'actor' | 'tenant' | 'token' | 'row' | 'handle' | 'digest', string>> = {}
) {
  const actor = patch.actor ?? f.actor;
  const tenant = patch.tenant ?? f.tenant;
  const row = patch.row ?? f.row;
  const handle = patch.handle ?? f.handle;
  const [{ digest }] =
    await tx`select encode(sha256(convert_to(jsonb_build_array(${actor}::text,${tenant}::text,${row}::text,${handle}::text)::text,'UTF8')),'hex') as digest`;
  const [{ result }] =
    await tx`select b2a.verify_finance(${actor},${tenant},${patch.token ?? f.token},${row},${handle},${key},${patch.digest ?? digest}) as result`;
  return result as {
    ok: boolean;
    code?: string;
    commandId?: string;
    status?: string;
    versionId?: string;
  };
}
