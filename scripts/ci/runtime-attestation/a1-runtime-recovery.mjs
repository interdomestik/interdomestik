import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PgDialect } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { require as loadTs } from 'tsx/cjs/api';
import {
  MARKER,
  OPERATION,
  PROJECT,
  ROLE,
  assertA1Dispatch,
  orderedLedgerDigest,
  recoveryAdmission,
  requireA1,
  verifyTarget,
  verifyLedger,
} from './a1-staging-authority.mjs';
import {
  EnrolError,
  enrolA1,
  lockA1Enrollment,
  sha256,
  verifyA1Enrollment,
  verifyA1Marker,
} from './enrol-core.mjs';
import { a1RuntimeAuthority, proveRestricted } from './enrol-privileges.mjs';
import { checkedOutSha } from './enrol-staging.mjs';
import { readExpectedLedger } from './journal.mjs';

let baselineModule;
async function verifyJournalBaseline(tx) {
  const { classifyA1RecoveryBaseline } = (baselineModule ??= loadTs(
    '../../../packages/database/src/seed-first-build/classify.ts',
    import.meta.url
  ));
  // PostgreSQL renders constraint intervals in the style used by the fingerprint pins.
  await tx`SET LOCAL IntervalStyle = 'postgres'`;
  const dialect = new PgDialect();
  const result = await classifyA1RecoveryBaseline({
    execute(query) {
      const { sql, params } = dialect.sqlToQuery(query);
      return tx.unsafe(sql, params);
    },
  });
  requireA1(result.baseline === true, 'A1_BASELINE_REFUSED');
  await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
}

/** The approved credential alphabet is already in SASLprep normal form. */
export function scramVerifier(password) {
  requireA1(/^[A-Za-z0-9_-]{32,128}$/u.test(password), 'A1_CREDENTIAL_REFUSED');
  const salt = randomBytes(16);
  const rounds = 4096;
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const key = label => createHmac('sha256', salted).update(label).digest();
  const stored = createHash('sha256').update(key('Client Key')).digest('base64');
  const server = key('Server Key').toString('base64');
  return `SCRAM-SHA-256$${rounds}:${salt.toString('base64')}$${stored}:${server}`;
}

const migrationLock = tx =>
  tx`SELECT pg_catalog.pg_try_advisory_lock(673167055,-773281837) AS locked`;
const unlock = tx => tx`SELECT pg_catalog.pg_advisory_unlock(673167055,-773281837) AS unlocked`;
// postgres.js reserved clients do not expose begin(). Keep the lock and both commits on that client.
async function transaction(sql, kind, work, commit) {
  await sql.unsafe(kind === 'read' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
  try {
    await sql.unsafe(`SET LOCAL search_path = pg_catalog, pg_temp;
      SET LOCAL statement_timeout = '15s'; SET LOCAL lock_timeout = '3s';
      SET LOCAL transaction_timeout = '60s'; SET LOCAL idle_in_transaction_session_timeout = '15s';
      SET LOCAL synchronous_commit = on; SET LOCAL row_security = off`);
    const result = await work(sql);
    if (kind === 'read') await sql`ROLLBACK`;
    else {
      try {
        const ack = await commit(sql);
        requireA1(ack.command === 'COMMIT', 'COMMIT_UNACKNOWLEDGED');
      } catch {
        throw new EnrolError('COMMIT_UNACKNOWLEDGED');
      }
    }
    return result;
  } catch (error) {
    if (error?.code !== 'COMMIT_UNACKNOWLEDGED') {
      const result = await sql`ROLLBACK`.catch(() => null);
      requireA1(result?.command === 'ROLLBACK', 'ROLLBACK_UNACKNOWLEDGED');
    }
    throw error;
  }
}

async function verifyAbsent(tx, inputs) {
  const [{ absent }] =
    await tx`SELECT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = ${ROLE}) AS absent`;
  requireA1(absent, 'A1_RUNTIME_ALREADY_EXISTS');
  await verifyA1Marker(tx, inputs);
}

async function checkRuntime(tx, expected, enrolled) {
  const state = await a1RuntimeAuthority(tx, ROLE);
  requireA1(state?.enrollment === (enrolled ? 4 : 0), 'A1_RUNTIME_ACL_REFUSED');
  const snapshot = {
    runtimeOid: state.oid,
    applicationAclSha256: sha256(JSON.stringify(state.application)),
  };
  if (expected)
    requireA1(
      expected.runtimeOid === snapshot.runtimeOid &&
        expected.applicationAclSha256 === snapshot.applicationAclSha256,
      'A1_RUNTIME_DRIFT'
    );
  return snapshot;
}

function failedTransaction(writing, code) {
  if (!writing) return 'not_started';
  return code.endsWith('_UNACKNOWLEDGED') ? 'unknown' : 'not_committed';
}

export async function recoverRuntime({ sql, restricted, input, password, receipt, hooks = {} }) {
  const { approval, target, reset, entries } = input;
  const inputs = { role: ROLE, marker: MARKER, markerState: reset.markerState };
  const commit = hooks.commit ?? (tx => tx`COMMIT`);
  const requireLiveApproval = () => requireA1(Date.now() < input.deadline, 'A1_APPROVAL_EXPIRED');
  let writing = null;
  let locked = false;
  try {
    const pid = await transaction(sql, 'read', async tx => {
      const pid = await verifyTarget(tx, input);
      await verifyJournalBaseline(tx);
      if (approval.phase === 'provision') await verifyAbsent(tx, inputs);
      return pid;
    });
    receipt.phase = 'TARGET_VERIFIED';
    [{ locked }] = await migrationLock(sql);
    requireA1(locked, 'A1_MIGRATION_LOCK_CONTENDED');
    let expected = approval;
    if (approval.phase === 'provision') {
      writing = 'provision';
      expected = await transaction(
        sql,
        'write',
        async tx => {
          await verifyTarget(tx, input, pid);
          await verifyJournalBaseline(tx);
          await verifyAbsent(tx, inputs);
          requireLiveApproval();
          // Only the generated SCRAM verifier alphabet can enter the role statement.
          const verifier = scramVerifier(password);
          await tx.unsafe(`CREATE ROLE interdomestik_runtime_rls LOGIN NOINHERIT NOSUPERUSER
          NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${verifier}'`);
          await tx`SELECT public.interdomestik_apply_runtime_grants(${ROLE}::pg_catalog.name)`;
          const state = await checkRuntime(tx, null, false);
          await hooks.beforeCommit?.(writing);
          requireLiveApproval();
          return state;
        },
        tx => commit(tx, writing)
      );
      writing = null;
      Object.assign(receipt, expected, { phase: 'RUNTIME_PROVISIONED' });
    }
    const enrolled = approval.phase === 'reconcile-enrolment';
    await transaction(sql, 'read', async tx => {
      await verifyTarget(tx, input, pid);
      await checkRuntime(tx, expected, enrolled);
      if (enrolled) await verifyA1Enrollment(tx, inputs);
      else await verifyA1Marker(tx, inputs);
      await proveRestricted(tx, restricted, target, pid, inputs, entries, enrolled);
    });
    Object.assign(receipt, {
      phase: enrolled ? 'ENROLLED' : 'RUNTIME_PROVISIONED',
      runtimeOid: expected.runtimeOid,
      applicationAclSha256: expected.applicationAclSha256,
    });
    if (approval.phase === 'reconcile-provisioning') return;
    if (!enrolled) {
      writing = 'enrolment';
      await transaction(
        sql,
        'write',
        async tx => {
          await lockA1Enrollment(tx);
          await verifyTarget(tx, input, pid);
          await verifyJournalBaseline(tx);
          await checkRuntime(tx, expected, false);
          await proveRestricted(tx, restricted, target, pid, inputs, entries, false);
          requireLiveApproval();
          await enrolA1(tx, inputs);
          await checkRuntime(tx, expected, true);
          await verifyLedger(tx, entries);
          await hooks.beforeCommit?.(writing);
          requireLiveApproval();
        },
        tx => commit(tx, writing)
      );
      writing = null;
      receipt.phase = 'ENROLLED';
    }
    await transaction(sql, 'read', async tx => {
      await verifyTarget(tx, input, pid);
      await checkRuntime(tx, expected, true);
      await verifyA1Enrollment(tx, inputs);
      await proveRestricted(tx, restricted, target, pid, inputs, entries, true);
    });
    Object.assign(receipt, {
      phase: 'RUNTIME_VERIFIED',
      markerSha256: sha256(MARKER),
      ledgerSha256: orderedLedgerDigest(entries),
    });
  } catch (error) {
    receipt.code = error instanceof EnrolError ? error.code : 'A1_DATABASE_REFUSED';
    receipt.transaction = failedTransaction(writing, receipt.code);
    receipt.pendingPhase = writing;
  } finally {
    if (locked && receipt.transaction !== 'unknown') {
      const [released] = await unlock(sql).catch(() => []);
      if (!released?.unlocked) receipt.code ??= 'A1_CLEANUP_REFUSED';
    }
  }
}

function connect(target, credentials) {
  return postgres({
    host: target.host,
    port: target.port,
    database: target.database,
    ...credentials,
    ssl: target.ssl,
    max: 1,
    prepare: false,
    connect_timeout: 10,
    debug: false,
    onnotice: () => {},
    connection: {
      application_name: 'ida_a1_runtime_recovery',
      statement_timeout: 15000,
      idle_in_transaction_session_timeout: 15000,
    },
  });
}

export async function runRecovery(options) {
  const { env, head, root, open = connect, now = Date.now, fetchImpl = fetch } = options;
  const receipt = {
    operation: OPERATION,
    projectRef: PROJECT,
    runtimeRole: ROLE,
    phase: 'HOLD',
    code: null,
  };
  let admin;
  try {
    assertA1Dispatch(env, head);
    const input = await recoveryAdmission(env, head, readExpectedLedger(root), { now, fetchImpl });
    Object.assign(receipt, {
      sourceSha: head,
      runId: env.GITHUB_RUN_ID,
      attempt: 1,
      authoritySha256: input.approval.authoritySha256,
      reset: input.reset,
      resetReadbackSha256: input.approval.resetReadbackSha256,
      providerFenceSha256: input.approval.providerFenceSha256,
      journalSha256: input.approval.journalSha256,
      approvalSha256: sha256(env.A1_RUNTIME_APPROVAL),
    });
    requireA1(now() < input.deadline, 'A1_APPROVAL_EXPIRED');
    admin = open(input.target, input.admin);
    const restricted = async work => {
      const client = open(input.target, input.restricted);
      try {
        return await work(client);
      } finally {
        await client.end({ timeout: 5 });
      }
    };
    const sql = await admin.reserve();
    await recoverRuntime({ sql, restricted, input, password: input.restricted.password, receipt });
  } catch (error) {
    receipt.code = error instanceof EnrolError ? error.code : 'A1_RUNNER_REFUSED';
  } finally {
    await admin?.end({ timeout: 5 }).catch(() => {
      receipt.code ??= 'A1_CLEANUP_REFUSED';
    });
  }
  receipt.ok = receipt.code === null && receipt.phase === 'RUNTIME_VERIFIED';
  return receipt;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = process.cwd();
  const receipt = await runRecovery({ env: process.env, head: checkedOutSha(root), root });
  const dir = path.join(root, 'tmp', 'a1-runtime-recovery');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`A1 recovery: ${receipt.phase} ${receipt.code ?? 'OK'}`);
  const provisioned = !receipt.code && receipt.phase === 'RUNTIME_PROVISIONED';
  process.exitCode = receipt.ok || provisioned ? 0 : 1;
}
