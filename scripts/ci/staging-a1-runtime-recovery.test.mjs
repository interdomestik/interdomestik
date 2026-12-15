import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  DOOR, MARKER, OPERATION, PROJECT, REPOSITORY, ROLE, WORKFLOW, orderedLedgerDigest, verifyTarget,
} from './runtime-attestation/a1-staging-authority.mjs';
import { scramVerifier } from './runtime-attestation/a1-runtime-recovery.mjs';
import { collectA1 } from './runtime-attestation/collect.mjs';
import { readExpectedLedger } from './runtime-attestation/journal.mjs';

const root = process.cwd();
const head = 'a'.repeat(40);
const now = Date.parse('2026-12-14T18:00:00Z');
const hash = text => createHash('sha256').update(text).digest('hex');
const digest = hash('synthetic protected evidence');
const journal = readExpectedLedger(root);
const host = 'immutable-a1-qualified.vercel.app';
const password = 'synthetic-observer-password-canary';
const cookie = 'better-auth.session_token=synthetic-cookie-canary';
const staged = 'synthetic-runtime-password-canary';
const image = `sha256:${hash('source')}`;
const output = `sha256:${hash('output')}`;
const deployment = {
  hostname: host,
  canonicalHost: DOOR,
  commitSha: head,
  sourceImageDigest: image,
  vercelOutputDigest: output,
};
const envBase = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: REPOSITORY,
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_JOB: 'attest',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF: WORKFLOW,
  GITHUB_WORKFLOW_SHA: head,
  GITHUB_SHA: head,
  GITHUB_RUN_ID: '123',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_ACTOR: 'operator',
  GITHUB_TRIGGERING_ACTOR: 'operator',
};
const resetEvidence = {
  authoritySha256: digest,
  resetReadbackSha256: digest,
  journalSha256: journal.journalSha256,
  ledgerSha256: orderedLedgerDigest(journal.entries),
  providerFenceSha256: digest,
  reset: {
    reservationRef: 'reset-1', xid8: '4294967297', fenceGeneration: '7', reader: 'reader',
    markerState: 'absent', grantDefinitionSha256: digest, postStateSha256: digest,
    primaryLineageSha256: digest, executorExitSha256: digest, readerExitSha256: digest,
  },
};

test('A1 recovery modules load from a tsx CommonJS caller', () => {
  const probe = `
    const assert = require('node:assert/strict');
    const authority = require('./scripts/ci/runtime-attestation/a1-staging-authority.mjs');
    assert.equal(typeof authority.recoveryAdmission, 'function');
    import('./scripts/ci/runtime-attestation/a1-runtime-recovery.mjs').then(recovery => {
      assert.equal(typeof recovery.recoverRuntime, 'function');
      console.log('A1_MODULES_LOADED');
    });
  `;
  const output = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=commonjs', '--eval', probe], {
    cwd: root,
    stdio: 'pipe',
    encoding: 'utf8',
  });
  assert.match(output, /A1_MODULES_LOADED/u);
});

test('A1 derives a compatible, salted SCRAM verifier without embedding the cleartext', () => {
  const verifier = scramVerifier(staged);
  assert.match(
    verifier,
    /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$/u
  );
  assert.ok(!verifier.includes(staged));
  assert.notEqual(verifier, scramVerifier(staged));
  assert.throws(() => scramVerifier(`${staged}'`), /A1_CREDENTIAL_REFUSED/u);
});

test('A1 refuses a replica before reading the replay or runtime pre-state', async () => {
  let queries = 0;
  const definition = 'journal grant definition';
  const sql = () => {
    queries++;
    return [{ primary: false, allowed: true, pid: 12, database: '42', cluster: '987', definition }];
  };
  await assert.rejects(
    () =>
      verifyTarget(
        sql,
        {
          target: { databaseOid: '42', systemIdentifier: '987' },
          reset: { grantDefinitionSha256: hash(definition) },
        },
        12
      ),
    { code: 'A1_TARGET_IDENTITY_REFUSED' }
  );
  assert.equal(queries, 1);
});

function attestEnv(changes = {}, receiptChanges = {}) {
  const receipt = JSON.stringify({
    ok: true,
    operation: OPERATION,
    projectRef: PROJECT,
    runtimeRole: ROLE,
    runtimeOid: '42',
    applicationAclSha256: digest,
    sourceSha: head,
    phase: 'RUNTIME_VERIFIED',
    ...resetEvidence,
    markerSha256: hash(MARKER),
    ...receiptChanges,
  });
  return {
    ...envBase,
    A1_RUNTIME_RECEIPT: receipt,
    A1_RUNTIME_APPROVAL: JSON.stringify({
      repository: REPOSITORY, workflow: WORKFLOW, head, runId: '123', attempt: 1,
      operator: 'operator', reviewer: 'reviewer', expiresAt: '2026-12-14T18:15:00Z',
      ...resetEvidence,
      operation: `${OPERATION}:attest`,
      recoveryEvidenceSha256: digest,
      runtimeReceiptSha256: hash(receipt),
      credentialPublicationSha256: digest,
      eligibleRevertSha256: digest,
      firstGIngSha256: digest,
      bootstrapSha256: digest,
      w6w6rSha256: digest,
      repeatedGIngSha256: hash('repeat'),
      journeysSha256: digest,
      providerBindingSha256: digest,
      deployment,
      ...changes,
    }),
    RUNTIME_ATTESTATION_OBSERVER_EMAIL: 'observer@example.invalid',
    RUNTIME_ATTESTATION_OBSERVER_PASSWORD: password,
  };
}

function web(changes = {}) {
  const calls = [];
  const fetchImpl = (url, init) => {
    const { hostname, pathname } = new URL(url);
    calls.push({ hostname, pathname, init });
    const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers });
    if (pathname.endsWith('release-attestation.json')) {
      if (changes.redirect && hostname === DOOR)
        return Response.redirect(`https://${host}${pathname}`);
      return json({
        ...deployment,
        environment: 'staging',
        ...changes.metadata,
        ...(hostname === DOOR ? changes.canonical : {}),
      });
    }
    assert.equal(hostname, DOOR, 'observer traffic on canonical door only');
    assert.equal(init.redirect, 'manual');
    if (pathname.endsWith('/sign-in/email')) {
      assert.equal(init.headers.Origin, `https://${DOOR}`);
      assert.equal(JSON.parse(init.body).password, password);
      return json({}, 200, { 'set-cookie': `${cookie}; HttpOnly; Secure` });
    }
    if (init.method === 'GET')
      return json({
        status: 'healthy',
        services: { database: { status: changes.unhealthy ? 'unhealthy' : 'healthy' } },
        build: { commitSha: head, deployEnv: 'staging' },
      });
    assert.equal(init.headers.cookie, cookie);
    if (changes.status)
      return json(
        { error: changes.status === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN' },
        changes.status
      );
    return json({
      challenge: JSON.parse(init.body).challenge,
      commitSha: head,
      sessionUser: ROLE,
      currentUser: ROLE,
      configuredRole: null,
      serverVersionNum: 170012,
      observedAt: new Date(now).toISOString(),
      login: {
        name: ROLE,
        rolcanlogin: true,
        rolinherit: false,
        rolsuper: false,
        rolbypassrls: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
      },
      memberships: [],
      reachableRoles: [],
      ownedObjectCount: 0,
      databasePrivileges: ['CONNECT'],
      roleSettings: [],
      effectiveSettings: ['row_security=on'],
      backendMarker: MARKER,
      migrationLedger: journal.entries.map(({ hash, when }) => ({ hash, createdAt: when })),
      ...changes.observation,
    });
  };
  return { calls, fetchImpl };
}

const attest = (env, fetchImpl, clock = () => now) =>
  collectA1({ env, head, root, fetchImpl, now: clock });

test('A1 web handoff requires both G-ING acceptances, bootstrap, and the matching verified runtime receipt', async () => {
  for (const env of [
    attestEnv({ firstGIngSha256: null }),
    attestEnv({ repeatedGIngSha256: null }),
    attestEnv({ bootstrapSha256: null }),
    attestEnv({ w6w6rSha256: null }),
    attestEnv({ deployment: { ...deployment, canonicalHost: host } }),
    attestEnv({}, { phase: 'ENROLLED' }),
    attestEnv({}, { markerSha256: digest }),
    attestEnv({}, { reset: { ...resetEvidence.reset, reservationRef: 'wrong' } }),
    attestEnv({}, { resetReadbackSha256: hash('a different readback') }),
    { ...attestEnv(), A1_RUNTIME_RECEIPT: undefined },
  ]) {
    let requests = 0;
    const receipt = await attest(env, () => {
      requests++;
    });
    assert.equal(requests, 0);
    assert.match(receipt.failureCodes[0], /^A1_(?:INGRESS|RUNTIME)_HANDOFF_REFUSED$/u);
  }
});

test('A1 proves immutable identity, then sends sign-in and fresh health challenge only to the canonical door', async () => {
  const first = web();
  const receipt = await attest(attestEnv(), first.fetchImpl);
  assert.equal(receipt.status, 'PASS', JSON.stringify(receipt.failureCodes));
  assert.deepEqual(
    first.calls.map(({ hostname }) => hostname),
    [host, DOOR, DOOR, DOOR, DOOR, DOOR]
  );
  assert.equal(first.calls[0].init.body, undefined);
  assert.equal(first.calls[0].init.headers?.cookie, undefined);
  assert.notEqual((await attest(attestEnv(), web().fetchImpl)).challenge, receipt.challenge);
  assert.ok(![password, cookie, MARKER].some(value => JSON.stringify(receipt).includes(value)));
});

test('A1 refuses drift, alternate-host redirects and unhealthy or unauthorized observations', async () => {
  for (const [changes, expected] of [
    [{ metadata: { commitSha: 'b'.repeat(40) } }, 'DEPLOYMENT_COMMIT_MISMATCH'],
    [{ metadata: { sourceImageDigest: `sha256:${digest}` } }, 'A1_DEPLOYMENT_DIGEST_MISMATCH'],
    [{ canonical: { vercelOutputDigest: `sha256:${digest}` } }, 'A1_CANONICAL_DEPLOYMENT_MISMATCH'],
    [{ redirect: true }, 'A1_CANONICAL_DEPLOYMENT_MISMATCH'],
    [{ status: 401 }, 'OBSERVATION_UNAUTHENTICATED'],
    [{ status: 403 }, 'OBSERVATION_FORBIDDEN'],
    [{ observation: { observedAt: '2026-12-13T18:00:00Z' } }, 'A1_OBSERVATION_STALE'],
    [{ observation: { challenge: 'stale-challenge' } }, 'CHALLENGE_MISMATCH'],
    [{ observation: { backendMarker: 'wrong' } }, 'BACKEND_MARKER_MISMATCH'],
    [{ observation: { migrationLedger: [] } }, 'LEDGER_MISMATCH'],
    [{ observation: { currentUser: 'postgres' } }, 'CURRENT_USER_MISMATCH'],
    [{ observation: { configuredRole: ROLE } }, 'CONFIGURED_ROLE_PRESENT'],
    [{ unhealthy: true }, 'A1_DATABASE_UNHEALTHY'],
  ]) {
    const mock = web(changes);
    const receipt = await attest(attestEnv(), mock.fetchImpl);
    assert.equal(receipt.status, 'FAIL');
    assert.ok(receipt.failureCodes.includes(expected), JSON.stringify(receipt.failureCodes));
    assert.equal(receipt.observed, null);
    if (expected.includes('DEPLOYMENT')) assert.ok(mock.calls.every(call => !call.init.body));
  }
});

test('A1 expiry stops sign-in, either health request, final metadata and PASS', async () => {
  const env = attestEnv({ expiresAt: new Date(now + 1000).toISOString() });
  for (const requests of [2, 3, 4, 5, 6]) {
    const mock = web();
    let elapsed = 0;
    const receipt = await attest(
      env,
      (url, init) => {
        if (requests === 2) elapsed += 650;
        else if (mock.calls.length + 1 === requests) elapsed += 1000;
        return mock.fetchImpl(url, init);
      },
      () => now + elapsed
    );
    assert.equal(mock.calls.length, requests);
    assert.equal(receipt.status, 'FAIL');
    assert.deepEqual(receipt.failureCodes, ['A1_APPROVAL_EXPIRED']);
    assert.equal(receipt.observed, null);
  }
});
