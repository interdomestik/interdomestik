import { createHash, X509Certificate } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';

import {
  HOST,
  OPERATION,
  PROJECT,
  REPOSITORY,
  ROLE,
  WORKFLOW,
  orderedLedgerDigest,
} from './runtime-attestation/a1-staging-authority.mjs';
import { runRecovery } from './runtime-attestation/a1-runtime-recovery.mjs';
import { readExpectedLedger } from './runtime-attestation/journal.mjs';
import { STAGING_AUTHORITY } from './runtime-attestation/staging-authority.mjs';
import { collectorEnv } from './runtime-attestation/isolated-collect.mjs';
import { MODES, receiptPathFor } from './runtime-attestation/receipt.mjs';

// U2-e wiring contract. In `observe` mode the collector runs inside the staging release-gate step
// on the immutable deployment, before the gate, with an allowlisted environment; its receipt is
// published with the staging evidence and never changes the gate's outcome. Switching to `enforce`
// is a reviewed change that must also wire the verdict into staging acceptance and rollback.

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = yaml.load(fs.readFileSync(path.join(rootDir, '.github/workflows/cd.yml'), 'utf8'));
const job = workflow.jobs['e2e-staging'];
const step = job.steps.find(candidate => candidate.name === 'Run Staging Release Gate');
const upload = job.steps.find(
  candidate => candidate.name === 'Upload staging verification artifacts'
);
const OBSERVER = ['RUNTIME_ATTESTATION_OBSERVER_EMAIL', 'RUNTIME_ATTESTATION_OBSERVER_PASSWORD'];

test('U2-e: the collector observes the exact immutable staging deployment of this commit', () => {
  assert.equal(
    step.env.RUNTIME_ATTESTATION_HOSTNAME,
    '${{ needs.deploy-staging.outputs.hostname }}'
  );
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
  assert.deepEqual(
    Object.keys(env).filter(name => name.startsWith('RELEASE_GATE_')),
    []
  );
  for (const name of [...OBSERVER, 'VERCEL_AUTOMATION_BYPASS_SECRET', 'RUNTIME_ATTESTATION_MODE'])
    assert.ok(name in env, name);
  assert.ok(!('DATABASE_URL' in collectorEnv({ DATABASE_URL: 'x' })));
});

test("U2-e: the receipt is written only to this run's evidence file, built from the run id", () => {
  const configured = step.env.RUNTIME_ATTESTATION_RECEIPT_PATH.replace(
    '${{ github.run_id }}',
    '42'
  );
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
  assert.deepEqual(
    Object.keys(writer.env)
      .filter(key => writer.env[key].includes('secrets.'))
      .sort(),
    ['A1_ADMIN_URL', 'A1_RUNTIME_URL']
  );
  assert.deepEqual(
    Object.keys(reader.env)
      .filter(key => reader.env[key].includes('secrets.'))
      .sort(),
    [...OBSERVER, 'VERCEL_AUTOMATION_BYPASS_SECRET'].sort()
  );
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

const root = rootDir;
const head = 'a'.repeat(40);
const now = Date.parse('2026-12-14T18:00:00Z');
const hash = text => createHash('sha256').update(text).digest('hex');
const digest = hash('synthetic protected evidence');
const journal = readExpectedLedger(root);
const staged = 'synthetic-runtime-password-canary';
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
const approval = {
  repository: REPOSITORY,
  workflow: WORKFLOW,
  head,
  runId: '123',
  attempt: 1,
  operator: 'operator',
  reviewer: 'reviewer',
  expiresAt: '2026-12-14T18:15:00Z',
  journalSha256: journal.journalSha256,
  ledgerSha256: orderedLedgerDigest(journal.entries),
  providerFenceSha256: digest,
  recoveryEvidenceSha256: digest,
};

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

function recoverEnv(changes = {}, resetChanges = {}, approvalChanges = {}) {
  const targetText = JSON.stringify({ ...target, ...changes });
  const resetText = JSON.stringify({
    accepted: true,
    executorExited: true,
    head,
    reader: 'reader',
    authoritySha256: hash(targetText),
    ledgerSha256: approval.ledgerSha256,
    grantDefinitionSha256: digest,
    markerState: 'absent',
    ...resetChanges,
  });
  return {
    ...envBase,
    A1_RUNTIME_TARGET: targetText,
    A1_RESET_READBACK: resetText,
    A1_RUNTIME_APPROVAL: JSON.stringify({
      ...approval,
      authoritySha256: hash(targetText),
      resetReadbackSha256: hash(resetText),
      operation: `${OPERATION}:recover`,
      phase: 'provision',
      ...approvalChanges,
    }),
    A1_ADMIN_URL: `postgresql://postgres:admin-canary@${HOST}:5432/postgres`,
    A1_RUNTIME_URL: `postgresql://${ROLE}:${staged}@${HOST}/postgres?sslmode=verify-full`,
  };
}

test('A1 refuses incorrect dispatch, target, TLS, phase and reset evidence before opening a client', async () => {
  const good = recoverEnv();
  for (const [env, code] of [
    [
      { ...good, GITHUB_WORKFLOW_REF: WORKFLOW.replace('recovery', 'reset') },
      'A1_DISPATCH_REFUSED',
    ],
    [{ ...good, GITHUB_SHA: 'b'.repeat(40) }, 'A1_DISPATCH_REFUSED'],
    [{ ...good, GITHUB_RUN_ATTEMPT: '2' }, 'A1_DISPATCH_REFUSED'],
    [{ ...good, GITHUB_TRIGGERING_ACTOR: 'someone-else' }, 'A1_DISPATCH_REFUSED'],
    [recoverEnv({ projectRef: STAGING_AUTHORITY.projectRef }), 'A1_TARGET_REFUSED'],
    [recoverEnv({ host: STAGING_AUTHORITY.host }), 'A1_TARGET_REFUSED'],
    [recoverEnv({ caPem: 'untrusted-ca' }), 'A1_CA_REFUSED'],
    [recoverEnv({ caFingerprint: digest }), 'A1_CA_REFUSED'],
    [
      { ...good, A1_ADMIN_URL: good.A1_ADMIN_URL.replace(HOST, STAGING_AUTHORITY.host) },
      'A1_URL_REFUSED',
    ],
    [
      { ...good, A1_ADMIN_URL: good.A1_ADMIN_URL.replace(PROJECT, STAGING_AUTHORITY.projectRef) },
      'A1_URL_REFUSED',
    ],
    [
      { ...good, A1_RUNTIME_URL: good.A1_RUNTIME_URL.replace('verify-full', 'disable') },
      'A1_URL_REFUSED',
    ],
    [{ ...good, A1_RESET_READBACK: undefined }, 'A1_RESET_HANDOFF_REFUSED'],
    [recoverEnv({}, { executorExited: false }), 'A1_RESET_HANDOFF_REFUSED'],
    [recoverEnv({}, { reader: 'operator' }), 'A1_RESET_HANDOFF_REFUSED'],
    [recoverEnv({}, {}, { ledgerSha256: digest }), 'A1_APPROVAL_REFUSED'],
    [recoverEnv({}, {}, { runId: '124' }), 'A1_APPROVAL_REFUSED'],
    [recoverEnv({}, {}, { expiresAt: '2026-12-14T17:00:00Z' }), 'A1_APPROVAL_REFUSED'],
    [recoverEnv({}, {}, { phase: 'reconcile-enrolment' }), 'A1_PHASE_REFUSED'],
  ]) {
    let opens = 0;
    const receipt = await runRecovery({
      env,
      head,
      root,
      now,
      open: () => {
        opens++;
      },
    });
    assert.equal(opens, 0, code);
    assert.equal(receipt.code, code);
    assert.equal(receipt.ok, false);
    assert.ok(!JSON.stringify(receipt).includes(staged));
  }
});
