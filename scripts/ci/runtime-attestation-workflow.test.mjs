import { createHash, X509Certificate } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';

import {
  HOST, OPERATION, PROJECT, REPOSITORY, ROLE, WORKFLOW, orderedLedgerDigest,
} from './runtime-attestation/a1-staging-authority.mjs';
import { runRecovery } from './runtime-attestation/a1-runtime-recovery.mjs';
import { readExpectedLedger } from './runtime-attestation/journal.mjs';
import { STAGING_AUTHORITY } from './runtime-attestation/staging-authority.mjs';
import { collectorEnv } from './runtime-attestation/isolated-collect.mjs';
import { MODES, receiptPathFor } from './runtime-attestation/receipt.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = yaml.load(fs.readFileSync(path.join(rootDir, '.github/workflows/cd.yml'), 'utf8'));
const job = workflow.jobs['e2e-staging'];
const step = job.steps.find(candidate => candidate.name === 'Run Staging Release Gate');
const upload = job.steps.find(candidate => candidate.name === 'Upload staging verification artifacts');
const OBSERVER = ['RUNTIME_ATTESTATION_OBSERVER_EMAIL', 'RUNTIME_ATTESTATION_OBSERVER_PASSWORD'];

test('U2-e: the collector observes the exact immutable staging deployment of this commit', () => {
  assert.equal(step.env.RUNTIME_ATTESTATION_HOSTNAME, '${{ needs.deploy-staging.outputs.hostname }}');
  assert.equal(step.env.EXPECTED_COMMIT_SHA, '${{ github.sha }}');
  assert.equal(step.env.RUNTIME_ATTESTATION_CANONICAL_HOST, 'staging.interdomestik.com');
  assert.equal(job.environment.name, 'staging');
  assert.deepEqual(job.permissions, { contents: 'read' });
});

test('U2-e: enforce mode is explicit and the receipt is published with the staging evidence', () => {
  assert.ok(MODES.includes(step.env.RUNTIME_ATTESTATION_MODE));
  assert.equal(step.env.RUNTIME_ATTESTATION_MODE, 'enforce');
  assert.equal(
    step.env.RUNTIME_ATTESTATION_RECEIPT_PATH,
    `${job.env.EVIDENCE_DIR}/runtime-attestation/receipt.json`
  );
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with.path, '${{ env.EVIDENCE_DIR }}/**');
  assert.equal(upload.with['if-no-files-found'], 'error');
  for (const s of job.steps) assert.equal(s['continue-on-error'], undefined, s.name);
});

test('U2-e: the collector runs first, the gate always runs and keeps its own status', () => {
  const commands = step.run.split(/;\s*/u);
  const collect = commands.findIndex(c => c.includes('runtime-attestation/isolated-collect.mjs'));
  const gate = commands.findIndex(c => c.includes('release:gate:raw'));
  assert.ok(commands[0].startsWith('set -euo pipefail'));
  assert.ok(collect > 0 && collect < gate);
  assert.match(commands[collect], /\|\| attestation_status=\$\?$/u);
  assert.equal(commands.at(-1).trim(), 'exit "${attestation_status}"');
  // The gate never receives the observer account.
  for (const name of OBSERVER) assert.ok(commands[gate].includes(`-u ${name}`), name);
});

test('U2-e: observer secrets live only in this step; the collector sees an allowlist', () => {
  for (const name of OBSERVER) assert.equal(step.env[name], `\${{ secrets.${name} }}`, name);
  const text = yaml.dump(workflow);
  for (const name of OBSERVER)
    assert.equal(text.split(`secrets.${name}`).length - 1, 1, `${name} appears once`);
  const env = collectorEnv({
    ...Object.fromEntries(Object.keys(job.env).map(name => [name, 'x'])),
    ...Object.fromEntries(Object.keys(step.env).map(name => [name, 'x'])),
  });
  assert.deepEqual(Object.keys(env).filter(name => name.startsWith('RELEASE_GATE_')), []);
  for (const name of [...OBSERVER, 'VERCEL_AUTOMATION_BYPASS_SECRET', 'RUNTIME_ATTESTATION_MODE'])
    assert.ok(name in env, name);
  assert.ok(!('DATABASE_URL' in collectorEnv({ DATABASE_URL: 'x' })));
});

test("U2-e: the receipt is written only to this run's evidence file, built from the run id", () => {
  const configured = step.env.RUNTIME_ATTESTATION_RECEIPT_PATH.replace('${{ github.run_id }}', '42');
  assert.equal(receiptPathFor(rootDir, '42', configured), path.join(rootDir, configured));
  const refused = [
    ['43', configured],
    ['0', configured.replace('/42/', '/0/')],
    ['4.2', configured],
    ['../42', configured],
    ['42', 'tmp/cd-evidence/42/staging/runtime-attestation/../../x.json'],
    ['42', undefined],
  ];
  for (const [runId, candidate] of refused)
    assert.throws(() => receiptPathFor(rootDir, runId, candidate), /GITHUB_RUN_ID|RECEIPT_PATH/u);
});

const a1 = yaml.load(
  fs.readFileSync(path.join(rootDir, '.github/workflows/staging-a1-runtime-recovery.yml'), 'utf8')
);
test('A1 uses disjoint staging jobs and exact main checkout for each protected dispatch', () => {
  assert.deepEqual(Object.keys(a1.on), ['workflow_dispatch']);
  assert.deepEqual(a1.on.workflow_dispatch.inputs.operation.options, ['recover', 'attest']);
  assert.deepEqual(a1.permissions, { contents: 'read' });
  assert.equal(a1.concurrency['cancel-in-progress'], false);
  const { recover, attest } = a1.jobs;
  assert.deepEqual(recover.permissions, { contents: 'read', 'id-token': 'write' });
  assert.equal(attest.permissions, undefined);
  assert.equal(a1.jobs['select-recovery'].permissions, undefined);
  assert.equal(recover.needs, 'select-recovery');
  assert.match(a1.jobs[recover.needs].if, /inputs\.operation == 'recover'/u);
  assert.match(attest.if, /inputs\.operation == 'attest'/u);
  for (const candidate of [recover, attest]) {
    assert.match(candidate.if, /refs\/heads\/main/u);
    assert.deepEqual(candidate.environment, { name: 'staging', deployment: false });
    assert.match(candidate.steps[0].uses, /^actions\/checkout@[a-f0-9]{40}$/u);
    assert.deepEqual(candidate.steps[0].with, {
      ref: '${{ github.sha }}',
      'persist-credentials': false,
    });
    for (const step of candidate.steps) assert.equal(step['continue-on-error'], undefined);
  }
  const step = (job, command) => job.steps.find(step => step.run === command);
  const writer = step(recover, 'node scripts/ci/runtime-attestation/a1-runtime-recovery.mjs');
  const reader = step(attest, 'node scripts/ci/runtime-attestation/isolated-collect.mjs');
  assert.doesNotMatch(yaml.dump(a1), /A1_RESET_READBACK|A1_ADMIN_URL|A1_RUNTIME_ADMIN_URL/u);
  assert.deepEqual(writer.env, {
    A1_RUNTIME_TARGET: '${{ vars.A1_RUNTIME_TARGET }}',
    A1_RUNTIME_APPROVAL: '${{ vars.A1_RUNTIME_RECOVERY_APPROVAL }}',
    A1_CONTROL_ORIGIN: '${{ vars.A1_RUNTIME_CONTROL_ORIGIN }}',
    A1_RUNTIME_URL: '${{ secrets.A1_RUNTIME_STAGED_URL }}',
  });
  assert.deepEqual(Object.keys(reader.env).filter(key => reader.env[key].includes('secrets.')), [
    ...OBSERVER, 'VERCEL_AUTOMATION_BYPASS_SECRET',
  ]);
  assert.equal(reader.env.A1_RUNTIME_ATTESTATION, '1');
  const env = collectorEnv({
    ...reader.env,
    ...writer.env,
    DATABASE_URL: 'fixture',
    GITHUB_WORKFLOW_SHA: 'test',
  });
  assert.ok(env.A1_RUNTIME_RECEIPT && env.GITHUB_WORKFLOW_SHA);
  for (const key of ['A1_ADMIN_URL', 'A1_RUNTIME_URL', 'DATABASE_URL', 'A1_RESET_READBACK'])
    assert.ok(!(key in env));
});

const head = 'a'.repeat(40);
const now = Date.parse('2026-12-14T18:00:00Z');
const hash = text => createHash('sha256').update(text).digest('hex');
const digest = hash('synthetic protected evidence');
const journal = readExpectedLedger(rootDir);
const staged = 'synthetic-runtime-password-canary';
const origin = 'https://control.example.invalid';
const provisionerUrl = `postgresql://postgres:short-lived-canary@${HOST}:5432/postgres`;
const envBase = Object.fromEntries(
  Object.entries({
    ACTIONS: 'true',
    REPOSITORY,
    EVENT_NAME: 'workflow_dispatch',
    JOB: 'recover',
    REF: 'refs/heads/main',
    WORKFLOW_REF: WORKFLOW,
    WORKFLOW_SHA: head,
    SHA: head,
    RUN_ID: '123',
    RUN_ATTEMPT: '1',
    ACTOR: 'operator',
    TRIGGERING_ACTOR: 'operator',
  }).map(([key, value]) => [`GITHUB_${key}`, value])
);
const target = {
  projectRef: PROJECT,
  host: HOST,
  port: 5432,
  database: 'postgres',
  databaseOid: '42',
  adminUser: 'postgres',
  systemIdentifier: '12345',
  caPem: STAGING_AUTHORITY.caPem,
  caFingerprint: hash(new X509Certificate(STAGING_AUTHORITY.caPem).raw),
};
function recoverEnv(changes = {}, approvalChanges = {}) {
  const targetText = JSON.stringify({ ...target, ...changes });
  return {
    ...envBase,
    A1_RUNTIME_TARGET: targetText,
    A1_CONTROL_ORIGIN: origin,
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.actions.githubusercontent.com/oidc',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-canary',
    A1_RUNTIME_APPROVAL: JSON.stringify({
      operation: `${OPERATION}:recover`, phase: 'provision', approvalId: 'owner-approval-1',
      repository: REPOSITORY, workflow: WORKFLOW, head, runId: '123', attempt: 1,
      operator: 'operator', reviewer: 'reviewer', expiresAt: '2026-12-14T18:15:00Z',
      authoritySha256: hash(targetText), journalSha256: journal.journalSha256,
      ledgerSha256: orderedLedgerDigest(journal.entries), resetReadbackSha256: digest,
      providerFenceSha256: digest, recoveryEvidenceSha256: digest,
      reset: {
        reservationRef: 'reset-1', xid8: '4294967297', fenceGeneration: '7', reader: 'reader',
        markerState: 'absent', grantDefinitionSha256: digest, postStateSha256: digest,
        primaryLineageSha256: digest, executorExitSha256: digest, readerExitSha256: digest,
      },
      ...approvalChanges,
    }),
    A1_RUNTIME_URL: `postgresql://${ROLE}:${staged}@${HOST}/postgres?sslmode=verify-full`,
  };
}

function control(env, change = outcome => outcome) {
  const approval = JSON.parse(env.A1_RUNTIME_APPROVAL);
  const outcome = change({
    ...approval, ...target, state: 'COMMITTED_VERIFIED_HOLD', outcomeVersion: '42',
    active: true, fenceActive: true, executorExited: true, readerExited: true,
  });
  const calls = [];
  let issued = false;
  const fetchImpl = (url, init) => {
    calls.push(url.pathname);
    assert.equal(init.redirect, 'error');
    if (url.pathname === '/oidc') {
      assert.equal(url.origin, 'https://token.actions.githubusercontent.com');
      assert.equal(url.searchParams.get('audience'), origin);
      assert.equal(init.headers.authorization, 'Bearer request-canary');
      return Response.json({ value: 'signed.job.jwt' });
    }
    assert.equal(url.origin, origin);
    assert.equal(init.headers.authorization, 'Bearer signed.job.jwt');
    const body = JSON.parse(init.body);
    assert.equal(body.approval, env.A1_RUNTIME_APPROVAL);
    if (url.pathname === '/v1/recovery/outcome') return Response.json(outcome);
    assert.equal(url.pathname, '/v1/recovery/claim');
    assert.equal(body.outcomeVersion, outcome.outcomeVersion);
    if (issued) return new Response(null, { status: 409 });
    issued = true;
    const { reservationRef, fenceGeneration } = outcome.reset;
    return Response.json({
      approvalSha256: hash(body.approval), reservationRef, fenceGeneration,
      outcomeVersion: body.outcomeVersion, expiresAt: '2026-12-14T18:05:00Z', provisionerUrl,
    }, { status: 201 });
  };
  return { calls, fetchImpl };
}

const recover = (env, fetchImpl, open) => runRecovery({ env, head, root: rootDir, now: () => now, fetchImpl, open });

test('A1 refuses invalid dispatch, target, TLS, approval and phase before requesting authority', async () => {
  const good = recoverEnv();
  for (const [env, code] of [
    [{ ...good, GITHUB_WORKFLOW_REF: WORKFLOW.replace('recovery', 'reset') }, 'A1_DISPATCH_REFUSED'],
    [{ ...good, GITHUB_SHA: 'b'.repeat(40) }, 'A1_DISPATCH_REFUSED'],
    [{ ...good, GITHUB_RUN_ATTEMPT: '2' }, 'A1_DISPATCH_REFUSED'],
    [{ ...good, GITHUB_TRIGGERING_ACTOR: 'someone-else' }, 'A1_DISPATCH_REFUSED'],
    [recoverEnv({ projectRef: STAGING_AUTHORITY.projectRef }), 'A1_TARGET_REFUSED'],
    [recoverEnv({ host: STAGING_AUTHORITY.host }), 'A1_TARGET_REFUSED'],
    [recoverEnv({ caPem: 'untrusted-ca' }), 'A1_CA_REFUSED'],
    [
      recoverEnv({ caPem: `-----BEGIN CERTIFICATE-----${' '.repeat(22000)}!-----END CERTIFICATE-----` }),
      'A1_CA_REFUSED',
    ],
    [recoverEnv({ caFingerprint: digest }), 'A1_CA_REFUSED'],
    [{ ...good, A1_RUNTIME_URL: good.A1_RUNTIME_URL.replace('verify-full', 'disable') }, 'A1_URL_REFUSED'],
    [{ ...good, A1_CONTROL_ORIGIN: undefined, A1_RESET_READBACK: '{}' }, 'A1_CONTROL_UNAVAILABLE'],
    [{ ...good, ACTIONS_ID_TOKEN_REQUEST_URL: origin }, 'A1_CONTROL_UNAVAILABLE'],
    [{ ...good, A1_CONTROL_ORIGIN: `${origin}/unapproved-path` }, 'A1_CONTROL_UNAVAILABLE'],
    [recoverEnv({}, { ledgerSha256: digest }), 'A1_APPROVAL_REFUSED'],
    [recoverEnv({}, { runId: '124' }), 'A1_APPROVAL_REFUSED'],
    [recoverEnv({}, { expiresAt: '2026-12-14T17:00:00Z' }), 'A1_APPROVAL_REFUSED'],
    [recoverEnv({}, { phase: 'reconcile-enrolment' }), 'A1_PHASE_REFUSED'],
  ]) {
    const unexpected = test.mock.fn();
    const receipt = await recover(env, unexpected, unexpected);
    assert.equal(unexpected.mock.callCount(), 0, code);
    assert.equal(receipt.code, code);
  }
});

test('A1 refuses nonverified or mismatched reset outcomes before claiming a credential or opening SQL', async () => {
  const env = recoverEnv();
  for (const change of [
    ...['COMMITTED_UNVERIFIED_HOLD', 'OUTCOME_UNKNOWN', 'ROLLED_BACK_VERIFIED_HOLD'].map(state => o => ({ ...o, state })),
    ...['active', 'fenceActive', 'executorExited', 'readerExited'].map(key => o => ({ ...o, [key]: false })),
    ...Object.entries({ reservationRef: 'wrong', xid8: '42', fenceGeneration: '8', reader: 'wrong' })
      .map(([key, value]) => o => ({ ...o, reset: { ...o.reset, [key]: value } })),
  ]) {
    const { calls, fetchImpl } = control(env, change);
    const open = test.mock.fn();
    const receipt = await recover(env, fetchImpl, open);
    assert.equal(receipt.code, 'A1_RESET_HANDOFF_REFUSED');
    assert.deepEqual(calls, ['/oidc', '/v1/recovery/outcome']);
    assert.equal(open.mock.callCount(), 0);
  }
});

test('A1 opens only after the bound lease and refuses a replayed approval before opening again', async () => {
  const env = recoverEnv();
  const { calls, fetchImpl } = control(env);
  const open = test.mock.fn();
  const receipt = await recover(env, fetchImpl, open);
  assert.deepEqual(calls, ['/oidc', '/v1/recovery/outcome', '/v1/recovery/claim']);
  assert.equal(open.mock.callCount(), 1);
  assert.deepEqual(open.mock.calls[0].arguments[1], { username: 'postgres', password: 'short-lived-canary' });
  assert.deepEqual(receipt.reset, JSON.parse(env.A1_RUNTIME_APPROVAL).reset);
  const replay = await recover(env, fetchImpl, open);
  assert.equal(replay.code, 'A1_RECOVERY_CLAIM_REFUSED');
  assert.equal(open.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify({ receipt, replay }), /canary|signed\.job\.jwt/u);
});
