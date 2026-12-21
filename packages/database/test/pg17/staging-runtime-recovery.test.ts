import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { withDisposableClient, type DisposableClient } from '../../src/disposable-client';
import { ROLE } from '../../../../scripts/ci/runtime-attestation/a1-staging-authority.mjs';
import { sha256 } from '../../../../scripts/ci/runtime-attestation/enrol-core.mjs';
import { a1RuntimeAuthority } from '../../../../scripts/ci/runtime-attestation/enrol-privileges.mjs';
import { readExpectedLedger } from '../../../../scripts/ci/runtime-attestation/journal.mjs';
import { run as replay } from './staging-fresh-release.fixture';
import {
  proveRuntimeDependencies,
  removeProvisionedRuntime,
} from './staging-reset-authority.fixture';
import { checkPassword, readPhaseLog, startPhaseLog } from './staging-runtime-recovery-log.fixture';

type Mode = 'provision' | 'resume-enrolment' | 'reconcile-provisioning' | 'reconcile-enrolment';
type Hooks = {
  beforeCommit?: (phase: string) => Promise<void>;
  commit?: (tx: DisposableClient, phase: string) => Promise<unknown>;
};
const root = fileURLToPath(new URL('../../../..', import.meta.url));
const connect = <T>(url: URL, work: (sql: DisposableClient) => Promise<T>) =>
  withDisposableClient(url.toString(), { applicationName: 'a1_runtime_recovery_pg17' }, work);

function fixtureUrl() {
  const text = process.env.DATABASE_URL ?? '';
  const marker = process.env.INTERDOMESTIK_PG17_FIXTURE_MARKER ?? '';
  const match =
    /^postgresql:\/\/a1_recovery_fixture:([a-f0-9]{48})@127\.0\.0\.1:([1-9]\d{0,4})\/postgres$/u.exec(
      text
    );
  assert.ok(
    match?.[0] === text &&
      Number(match[2]) <= 65535 &&
      /^[a-f0-9]{48}$/u.test(marker) &&
      marker !== match[1] &&
      /^[a-f0-9]{40}$/u.test(process.env.GITHUB_SHA ?? '') &&
      process.env.A1_PG17_RECOVERY_CHECKOUT_SHA === process.env.GITHUB_SHA &&
      process.env.REQUIRE_STAGING_PG17_FRESH_RELEASE === '1' &&
      !process.env.DATABASE_URL_RLS &&
      !process.env.SEED_TARGET_CONFIRM &&
      !Object.keys(process.env).some(key => key.startsWith('PG')),
    'recovery fixture inputs refused'
  );
  return { url: new URL(text), marker };
}

async function prepare(sql: DisposableClient, marker: string, ownerVerifier: string) {
  const [state] = await sql`SELECT current_setting('server_version_num') = '170012'
    AND NOT pg_is_in_recovery() AND session_user = 'a1_recovery_fixture' AND current_user = session_user
    AND current_database() = 'postgres' AND current_setting('interdomestik.fixture_marker',true) = ${marker}
    AND inet_client_addr() IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND oid=10 AND rolsuper)
    AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE oid <> 10 AND rolname !~ '^pg_') AS allowed`;
  assert.equal(state.allowed, true, 'recovery fixture session refused');
  await sql.unsafe(`CREATE ROLE postgres LOGIN CREATEROLE BYPASSRLS PASSWORD '${ownerVerifier}'`);
  await sql.unsafe(`ALTER DATABASE postgres OWNER TO postgres;
    GRANT pg_read_all_stats TO postgres WITH SET FALSE, INHERIT TRUE, ADMIN FALSE;
    GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO postgres;
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth AUTHORIZATION postgres; CREATE SCHEMA storage AUTHORIZATION postgres;
    CREATE TABLE auth.users (id uuid PRIMARY KEY); ALTER TABLE auth.users OWNER TO postgres;
    CREATE TABLE storage.objects (id uuid PRIMARY KEY); ALTER TABLE storage.objects OWNER TO postgres;
    CREATE SCHEMA extensions AUTHORIZATION postgres; CREATE EXTENSION btree_gist WITH SCHEMA extensions;
    CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions;
    REVOKE ALL ON TABLE extensions.pg_stat_statements, extensions.pg_stat_statements_info FROM PUBLIC`);
}

async function denials(admin: DisposableClient, runtime: DisposableClient) {
  // Ordinary synthetic rows on this guarded database exercise live RLS without a sign-in account.
  await admin.unsafe(`INSERT INTO public.branches (id,tenant_id,name,slug)
    VALUES ('a1_office','tenant_ks','A1 office','a1-office');
    INSERT INTO public."user" (id,tenant_id,role,name,email,"emailVerified","createdAt","updatedAt") VALUES
      ('a1_agent','tenant_ks','agent','Synthetic agent','a1-agent@example.invalid',false,now(),now()),
      ('a1_member','tenant_ks','member','Synthetic member','a1-member@example.invalid',false,now(),now());
    INSERT INTO public.agent_clients (id,tenant_id,agent_id,member_id,status)
      VALUES ('a1_link','tenant_ks','a1_agent','a1_member','active');
    INSERT INTO public.office_agent_contact_requests
      (id,tenant_id,member_id,agent_id,attribution_id,office_branch_id,requested_by_user_id,create_key,agent_notice_id,office_notice_id)
      VALUES ('a1_contact','tenant_ks','a1_member','a1_agent','a1_link','a1_office','a1_agent','a1_key','a1_agent_notice','a1_office_notice')`);
  for (const [actor, role, tenant, expected] of [
    ['a1_agent', 'agent', 'tenant_ks', 1],
    ['a1_member', 'member', 'tenant_ks', 0],
    ['a1_agent', 'agent', 'tenant_mk', 0],
    ['a1_agent', 'staff', 'tenant_ks', 0],
    ['a1_missing', 'agent', 'tenant_ks', 0],
  ] as const) {
    await runtime.begin(async tx => {
      await tx`SELECT set_config('app.current_tenant_id',${tenant},true),
        set_config('app.current_access_tenant_id',${tenant},true),
        set_config('app.current_actor_id',${actor},true),set_config('app.current_actor_role',${role},true)`;
      const rows =
        await tx`SELECT id FROM public.office_agent_contact_requests WHERE id = 'a1_contact'`;
      assert.equal(rows.length, expected);
    });
  }
  for (const statement of [
    'UPDATE runtime_attestation.backend_marker SET marker = marker',
    'DELETE FROM drizzle.__drizzle_migrations WHERE false',
    "SELECT nextval('drizzle.__drizzle_migrations_id_seq')",
    'SELECT * FROM public.pilot_role_binding',
    'SELECT * FROM public.pilot_role_delegations',
    'SELECT * FROM public.pilot_role_receipts',
    'SELECT * FROM public.pilot_role_roster_approvals',
    'SET ROLE postgres',
  ])
    await assert.rejects(() => runtime.unsafe(statement), { code: '42501' }, statement);
  const [{ denied }] =
    await runtime`SELECT NOT has_schema_privilege(current_user,'drizzle','USAGE WITH GRANT OPTION')
    AND NOT has_schema_privilege(current_user,'runtime_attestation','USAGE WITH GRANT OPTION')
    AND NOT has_table_privilege(current_user,'runtime_attestation.backend_marker','SELECT WITH GRANT OPTION')
    AND NOT has_table_privilege(current_user,'drizzle.__drizzle_migrations','SELECT WITH GRANT OPTION') AS denied`;
  assert.equal(denied, true);
}

test('A1 recovery from an empty journal on disposable PG17.12', async t => {
  const { recoverRuntime, scramVerifier } =
    await import('../../../../scripts/ci/runtime-attestation/a1-runtime-recovery.mjs');
  const fixture = fixtureUrl();
  const ownerPassword = randomBytes(24).toString('hex');
  let password = randomBytes(24).toString('hex');
  const owner = new URL(fixture.url);
  owner.username = 'postgres';
  owner.password = ownerPassword;
  const runtime = new URL(fixture.url);
  runtime.username = ROLE;
  runtime.password = password;
  await connect(fixture.url, sql => prepare(sql, fixture.marker, scramVerifier(ownerPassword)));
  const applied = await connect(owner, sql => replay(sql, undefined, undefined, true));
  assert.equal(applied.journalCount, 130);
  await connect(owner, sql => sql`ALTER ROLE postgres SET IntervalStyle = 'iso_8601'`);
  const [proof] = await connect(owner, sql =>
    sql.begin('read only', async tx => {
      await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
      return tx`SELECT d.oid::text AS oid, pg_get_functiondef(
    'public.interdomestik_apply_runtime_grants(name)'::regprocedure) AS definition,
    (SELECT system_identifier::text FROM pg_control_system()) AS cluster
    FROM pg_database d WHERE datname = current_database()`;
    })
  );
  const input = {
    target: {
      adminUser: 'postgres',
      database: 'postgres',
      databaseOid: proof.oid,
      systemIdentifier: proof.cluster,
    },
    reset: { markerState: 'absent', grantDefinitionSha256: sha256(proof.definition) },
    entries: readExpectedLedger(root).entries,
    deadline: Date.now() + 120_000,
  };
  const observed = () =>
    connect(owner, async tx => {
      const state = await a1RuntimeAuthority(tx, ROLE);
      assert.ok(state);
      return {
        runtimeOid: state.oid,
        applicationAclSha256: sha256(JSON.stringify(state.application)),
      };
    });
  const run = (
    phase: Mode = 'provision',
    options: { hooks?: Hooks; runtime?: URL; binding?: typeof input; approved?: object } = {}
  ) =>
    connect(owner, async admin => {
      const sql = await admin.reserve();
      const receipt = { phase: 'HOLD', code: null as string | null };
      await recoverRuntime({
        sql,
        restricted: (work: (client: DisposableClient) => Promise<unknown>) =>
          connect(options.runtime ?? runtime, work),
        input: { ...(options.binding ?? input), approval: { phase, ...options.approved } },
        password,
        receipt,
        hooks: options.hooks,
      });
      const redacted = (value: string) => !JSON.stringify(receipt).includes(value);
      assert.ok(
        [password, ownerPassword, 'driver-detail-sentinel', 'SCRAM-SHA-256'].every(redacted)
      );
      return receipt;
    });
  const lose = (wanted: string): Hooks => ({
    commit: async (tx, phase) => {
      const ack = await tx`COMMIT`;
      if (phase === wanted) throw new Error('driver-detail-sentinel');
      return ack;
    },
  });
  const capture = () => connect(fixture.url, startPhaseLog);
  const redaction = (
    evidence: Awaited<ReturnType<typeof capture>>,
    present: boolean,
    statement?: string
  ) => connect(fixture.url, sql => checkPassword(sql, password, present, evidence, statement));
  await t.test('wrong cluster, database, owner, and journal drift cannot provision', async () => {
    for (const target of [
      { systemIdentifier: '1' },
      { databaseOid: '1' },
      { database: 'template1' },
      { adminUser: 'a1_recovery_fixture' },
    ]) {
      const binding = { ...input, target: { ...input.target, ...target } };
      assert.equal((await run('provision', { binding })).code, 'A1_TARGET_IDENTITY_REFUSED');
    }
    const binding = { ...input, entries: input.entries.slice(1) };
    assert.equal((await run('provision', { binding })).code, 'A1_LEDGER_REFUSED');
  });
  await t.test(
    'an extra tenant with empty auth and the full ledger refuses before CREATE ROLE',
    async () => {
      await connect(
        owner,
        sql => sql`INSERT INTO public.tenants (id, name, legal_name, country_code, code)
      VALUES ('a1_extra', 'Synthetic extra', 'Synthetic extra', 'MK', 'A1')`
      );
      try {
        const evidence = await capture();
        const result = await run();
        assert.equal(result.phase, 'HOLD');
        assert.equal(result.code, 'A1_BASELINE_REFUSED');
        const log = await connect(fixture.url, sql => readPhaseLog(sql, evidence, password));
        assert.ok(!log.includes(`CREATE ROLE ${ROLE}`));
      } finally {
        await connect(owner, sql => sql`DELETE FROM public.tenants WHERE id = 'a1_extra'`);
      }
    }
  );
  await t.test('migration lock excludes competing provisioners', async () => {
    await connect(owner, client =>
      client.begin(async tx => {
        await tx`SELECT pg_advisory_xact_lock(673167055,-773281837)`;
        assert.equal((await run()).code, 'A1_MIGRATION_LOCK_CONTENDED');
      })
    );
  });
  await t.test(
    'known rollback leaks no password and is not evidence for the next phase',
    async () => {
      const evidence = await capture();
      const result = await run('provision', {
        hooks: {
          beforeCommit: () => Promise.reject(new Error('driver-detail-sentinel')),
        },
      });
      assert.equal(result.code, 'A1_DATABASE_REFUSED');
      assert.equal(result.phase, 'TARGET_VERIFIED');
      await redaction(evidence, false);
      await assert.rejects(redaction(await capture(), false), {
        message: 'phase statement missing from PostgreSQL server log',
      });
    }
  );
  await t.test('lost acknowledgments require independent readback', async () => {
    const provisioningLog = await capture();
    assert.equal(
      (await run('provision', { hooks: lose('provision') })).code,
      'COMMIT_UNACKNOWLEDGED'
    );
    await redaction(provisioningLog, true);
    await connect(fixture.url, proveRuntimeDependencies);
    assert.equal((await run()).code, 'A1_RUNTIME_ALREADY_EXISTS');
    const approved = await observed();
    const unrelated = new URL(runtime);
    unrelated.pathname = '/template1';
    assert.equal(
      (await run('reconcile-provisioning', { runtime: unrelated, approved })).code,
      'A1_SESSION_PROOF_REFUSED'
    );
    assert.equal((await run('reconcile-provisioning', { approved })).phase, 'RUNTIME_PROVISIONED');
    const enrolmentLog = await capture();
    assert.equal(
      (await run('resume-enrolment', { approved, hooks: lose('enrolment') })).code,
      'COMMIT_UNACKNOWLEDGED'
    );
    await redaction(enrolmentLog, true, 'CREATE SCHEMA runtime_attestation');
    assert.equal((await run('resume-enrolment', { approved })).code, 'A1_RUNTIME_ACL_REFUSED');
    assert.equal((await run('reconcile-enrolment', { approved })).phase, 'RUNTIME_VERIFIED');
  });
  await t.test('preserved marker is verified before granting the new role OID', async () => {
    const before = await observed();
    await connect(fixture.url, removeProvisionedRuntime);
    const preserved = { ...input, reset: { ...input.reset, markerState: 'preserved' } };
    await connect(owner, sql => sql`GRANT USAGE ON SCHEMA runtime_attestation TO PUBLIC`);
    assert.equal((await run('provision', { binding: preserved })).code, 'A1_MARKER_ACL_REFUSED');
    await connect(owner, sql => sql`REVOKE USAGE ON SCHEMA runtime_attestation FROM PUBLIC`);
    const prior = new URL(runtime);
    runtime.password = password = randomBytes(24).toString('hex');
    const evidence = await capture();
    assert.equal((await run('provision', { binding: preserved })).phase, 'RUNTIME_VERIFIED');
    await assert.rejects(() => connect(prior, sql => sql`SELECT 1`), { code: '28P01' });
    assert.notEqual((await observed()).runtimeOid, before.runtimeOid);
    await redaction(evidence, true);
  });
  await t.test('real restricted login proves positive scope and required denials', async () => {
    await connect(owner, sql => connect(runtime, login => denials(sql, login)));
    await connect(fixture.url, removeProvisionedRuntime);
  });
});
