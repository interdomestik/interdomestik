import { X509Certificate } from 'node:crypto';

import { EnrolError, sha256 } from './enrol-core.mjs';
import { STAGING_EXPECTATION } from './staging-expectation.mjs';

export const OPERATION = 'ida.a1.staging-runtime-recovery.v1';
export const REPOSITORY = 'interdomestik/interdomestik';
export const WORKFLOW = `${REPOSITORY}/.github/workflows/staging-a1-runtime-recovery.yml@refs/heads/main`;
export const PROJECT = 'wqfdihmugkesueisnpdy';
export const HOST = `db.${PROJECT}.supabase.co`;
export const DOOR = 'staging.interdomestik.com';
export const PG_VERSION = 170012;
export const ROLE = STAGING_EXPECTATION.loginRole;
export const MARKER = 'ida.staging.backend-marker.v1:6b043c43-aa67-4f81-b313-1594ec6a5bce';
const isDigest = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
const SHA = /^[0-9a-f]{40}$/u;
const ID = /^[1-9]\d{0,19}$/u;
const ACTOR = /^[a-z0-9][a-z0-9-]{0,38}$/iu;
const PHASES = ['provision', 'resume-enrolment', 'reconcile-provisioning', 'reconcile-enrolment'];

export function requireA1(condition, code) {
  if (!condition) throw new EnrolError(code);
}

function json(text, code) {
  try {
    requireA1(typeof text === 'string' && Buffer.byteLength(text) <= 24000, code);
    const object = JSON.parse(text);
    if (object && typeof object === 'object' && !Array.isArray(object)) return object;
  } catch {
    // Only the fixed refusal leaves admission.
  }
  throw new EnrolError(code);
}

export function orderedLedgerDigest(entries) {
  return sha256(JSON.stringify(entries.map(({ hash, when }) => ({ hash, createdAt: when }))));
}

export function assertA1Dispatch(env, head, job = 'recover') {
  requireA1(
    env.GITHUB_ACTIONS === 'true' &&
      env.GITHUB_REPOSITORY === REPOSITORY &&
      env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
      env.GITHUB_REF === 'refs/heads/main' &&
      env.GITHUB_WORKFLOW_REF === WORKFLOW &&
      env.GITHUB_WORKFLOW_SHA === head &&
      env.GITHUB_JOB === job &&
      SHA.test(head ?? '') &&
      env.GITHUB_SHA === head &&
      ID.test(env.GITHUB_RUN_ID ?? '') &&
      env.GITHUB_RUN_ATTEMPT === '1' &&
      env.GITHUB_ACTOR === env.GITHUB_TRIGGERING_ACTOR,
    'A1_DISPATCH_REFUSED'
  );
}

function targetAuthority(text, now) {
  const target = json(text, 'A1_TARGET_REFUSED');
  const { projectRef, host, port, database, databaseOid, adminUser, systemIdentifier } = target;
  requireA1(
    projectRef === PROJECT &&
      host === HOST &&
      port === 5432 &&
      database === 'postgres' &&
      ID.test(databaseOid ?? '') &&
      adminUser === 'postgres' &&
      ID.test(systemIdentifier ?? '') &&
      isDigest(target.caFingerprint),
    'A1_TARGET_REFUSED'
  );
  let ca;
  try {
    const pem = target.caPem?.trim();
    if (/^-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----$/u.test(pem))
      ca = new X509Certificate(pem);
  } catch {
    // Invalid certificates are refused before opening a connection.
  }
  requireA1(
    ca?.ca === true &&
      sha256(ca.raw) === target.caFingerprint &&
      Date.parse(ca.validFrom) <= now &&
      now < Date.parse(ca.validTo),
    'A1_CA_REFUSED'
  );
  return { ...target, ssl: { ca: target.caPem, servername: HOST, rejectUnauthorized: true } };
}

function parseA1Url(text, username) {
  let url;
  let password;
  try {
    url = new URL(text);
    password = decodeURIComponent(url.password);
  } catch {
    throw new EnrolError('A1_URL_REFUSED');
  }
  requireA1(
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
      url.hostname === HOST &&
      (url.port === '' || url.port === '5432') &&
      url.pathname === '/postgres' &&
      url.username === username &&
      !url.hash &&
      ['', '?sslmode=require', '?sslmode=verify-full'].includes(url.search) &&
      password.length > 0,
    'A1_URL_REFUSED'
  );
  return { username, password };
}

function assertApproval(env, head, journal, operation, now) {
  assertA1Dispatch(env, head, operation);
  const approval = json(env.A1_RUNTIME_APPROVAL, 'A1_APPROVAL_REFUSED');
  const expiry = Date.parse(approval.expiresAt);
  requireA1(
    approval.operation === `${OPERATION}:${operation}` &&
      approval.repository === REPOSITORY &&
      approval.workflow === WORKFLOW &&
      approval.head === head &&
      approval.runId === env.GITHUB_RUN_ID &&
      approval.attempt === 1 &&
      ACTOR.test(approval.operator ?? '') &&
      ACTOR.test(approval.reviewer ?? '') &&
      approval.operator === env.GITHUB_ACTOR &&
      approval.reviewer.toLowerCase() !== approval.operator.toLowerCase() &&
      now < expiry &&
      expiry - now <= 60 * 60 * 1000 &&
      approval.journalSha256 === journal.journalSha256 &&
      approval.ledgerSha256 === orderedLedgerDigest(journal.entries) &&
      [
        'authoritySha256',
        'resetReadbackSha256',
        'providerFenceSha256',
        'recoveryEvidenceSha256',
      ].every(field => isDigest(approval[field])),
    'A1_APPROVAL_REFUSED'
  );
  return approval;
}

export function recoveryAdmission(env, head, journal, now = Date.now()) {
  const approval = assertApproval(env, head, journal, 'recover', now);
  const text = env.A1_RUNTIME_TARGET;
  const resetText = env.A1_RESET_READBACK;
  const target = targetAuthority(text, now);
  const reset = json(resetText, 'A1_RESET_HANDOFF_REFUSED');
  requireA1(
    approval.authoritySha256 === sha256(text) &&
      approval.resetReadbackSha256 === sha256(resetText) &&
      reset.accepted === true &&
      reset.executorExited === true &&
      reset.head === head &&
      ACTOR.test(reset.reader ?? '') &&
      reset.reader.toLowerCase() !== approval.operator.toLowerCase() &&
      reset.authoritySha256 === approval.authoritySha256 &&
      reset.ledgerSha256 === approval.ledgerSha256 &&
      isDigest(reset.grantDefinitionSha256) &&
      ['absent', 'preserved'].includes(reset.markerState),
    'A1_RESET_HANDOFF_REFUSED'
  );
  requireA1(
    PHASES.includes(approval.phase) &&
      (approval.phase === 'provision' ||
        (approval.backendExited === true &&
          ID.test(approval.runtimeOid ?? '') &&
          isDigest(approval.applicationAclSha256) &&
          isDigest(approval.runtimeReadbackSha256))),
    'A1_PHASE_REFUSED'
  );
  const admin = parseA1Url(env.A1_ADMIN_URL, target.adminUser);
  const restricted = parseA1Url(env.A1_RUNTIME_URL, ROLE);
  requireA1(
    /^[a-zA-Z0-9_-]{32,128}$/u.test(restricted.password) && restricted.password !== admin.password,
    'A1_CREDENTIAL_REFUSED'
  );
  return {
    approval,
    target,
    reset,
    admin,
    restricted,
    entries: journal.entries,
    deadline: Date.parse(approval.expiresAt),
  };
}

export function attestationAdmission(env, head, journal, now = Date.now()) {
  const approval = assertApproval(env, head, journal, 'attest', now);
  const text = env.A1_RUNTIME_RECEIPT;
  const receipt = json(text, 'A1_RUNTIME_HANDOFF_REFUSED');
  requireA1(
    approval.runtimeReceiptSha256 === sha256(text) &&
      receipt.ok === true &&
      receipt.phase === 'RUNTIME_VERIFIED' &&
      receipt.operation === OPERATION &&
      receipt.projectRef === PROJECT &&
      receipt.sourceSha === head &&
      receipt.authoritySha256 === approval.authoritySha256 &&
      receipt.resetReadbackSha256 === approval.resetReadbackSha256 &&
      receipt.ledgerSha256 === approval.ledgerSha256 &&
      receipt.markerSha256 === sha256(MARKER) &&
      receipt.runtimeRole === ROLE &&
      ID.test(receipt.runtimeOid ?? '') &&
      isDigest(receipt.applicationAclSha256),
    'A1_RUNTIME_HANDOFF_REFUSED'
  );
  const { deployment } = approval;
  requireA1(
    [
      'credentialPublicationSha256',
      'eligibleRevertSha256',
      'firstGIngSha256',
      'bootstrapSha256',
      'w6w6rSha256',
      'repeatedGIngSha256',
      'journeysSha256',
      'providerBindingSha256',
    ].every(field => isDigest(approval[field])) &&
      approval.firstGIngSha256 !== approval.repeatedGIngSha256 &&
      deployment?.canonicalHost === DOOR &&
      deployment.commitSha === head &&
      /^[a-z0-9][a-z0-9-]*\.vercel\.app$/u.test(deployment.hostname ?? '') &&
      [deployment.sourceImageDigest, deployment.vercelOutputDigest].every(value =>
        /^sha256:[0-9a-f]{64}$/u.test(value ?? '')
      ),
    'A1_INGRESS_HANDOFF_REFUSED'
  );
  return {
    deployment,
    deadline: Date.parse(approval.expiresAt),
    runtimeReceiptSha256: approval.runtimeReceiptSha256,
    providerBindingSha256: approval.providerBindingSha256,
    ledgerSha256: approval.ledgerSha256,
  };
}

export async function verifyTarget(tx, input, expectedPid) {
  const { target, reset } = input;
  const [state] = await tx`
    SELECT pg_backend_pid() AS pid, d.oid::text AS database,
      (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) AS cluster,
      pg_catalog.pg_get_functiondef(p.oid) AS definition,
      NOT pg_catalog.pg_is_in_recovery() AS primary,
      pg_catalog.inet_client_addr() IS NOT NULL
        AND pg_catalog.current_setting('server_version_num')::int = ${PG_VERSION}
        AND pg_catalog.current_setting('session_replication_role') = 'origin'
        AND session_user = ${target.adminUser} AND current_user = session_user
        AND r.rolcanlogin AND NOT r.rolsuper AND r.rolcreaterole
        AND NOT p.prosecdef AND p.proowner = r.oid AND p.prokind = 'f'
        AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
        AND coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()),false) = ${Boolean(target.ssl)}
        AS allowed
    FROM pg_catalog.pg_database d JOIN pg_catalog.pg_roles r ON d.datdba = r.oid
    JOIN pg_catalog.pg_proc p ON p.oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure
    WHERE d.datname = pg_catalog.current_database() AND d.datname = ${target.database}`;
  requireA1(
    state?.allowed === true &&
      state.primary === true &&
      state.database === target.databaseOid &&
      state.cluster === target.systemIdentifier &&
      (expectedPid === undefined || expectedPid === state.pid) &&
      sha256(state.definition) === reset.grantDefinitionSha256,
    'A1_TARGET_IDENTITY_REFUSED'
  );
  const [{ empty }] = await tx`
    SELECT NOT EXISTS (SELECT 1 FROM public."user") AND NOT EXISTS (SELECT 1 FROM public."account")
      AND NOT EXISTS (SELECT 1 FROM public."session") AND NOT EXISTS (SELECT 1 FROM public."verification")
      AND NOT EXISTS (SELECT 1 FROM auth.users) AND NOT EXISTS (SELECT 1 FROM storage.objects) AS empty`;
  requireA1(empty === true, 'A1_EMPTY_REPLAY_REFUSED');
  await verifyLedger(tx, input.entries);
  return state.pid;
}

export async function verifyLedger(tx, entries) {
  const rows = await tx`SELECT hash::text, created_at::text AS "createdAt"
    FROM drizzle.__drizzle_migrations ORDER BY id`;
  if (!(
    rows.length === entries.length &&
    rows.every(
      (row, i) => row.hash === entries[i].hash && row.createdAt === String(entries[i].when)
    )
  ))
    throw new EnrolError('A1_LEDGER_REFUSED');
}
