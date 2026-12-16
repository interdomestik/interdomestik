import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { makeRecord, signedRecord } from './release-identity-test-record.mjs';
import { doorSigner } from './release-identity-test-support.mjs';
import { buildInventory } from './release-artifact/artifact.mjs';
import { producerIdentity, releaseStamp } from './release-artifact/build.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';
import {
  BUNDLES,
  IMAGE,
  SLSA,
  verifiedProvenance,
  verifyInvocation,
} from './release-artifact/provenance.mjs';
import { authenticateRecord } from './release-identity/record.mjs';

const sha = '1'.repeat(40);
const imageDigest = `sha256:${'2'.repeat(64)}`;
const receipt = { environment: 'staging', sha, workflowSha: sha, runId: 42, runAttempt: 1 };
const stamp = releaseStamp(receipt, '3'.repeat(64), `staging-42-1-${'4'.repeat(32)}`);
const producer = producerIdentity(receipt, stamp.buildId);

function resultFor(subject, predicate) {
  const repo = 'https://github.com/interdomestik/interdomestik';
  const workflow = `${repo}/.github/workflows/cd.yml@refs/heads/main`;
  return [
    {
      verificationResult: {
        signature: {
          certificate: {
            issuer: 'https://token.actions.githubusercontent.com',
            sourceRepositoryURI: repo,
            sourceRepositoryDigest: sha,
            sourceRepositoryRef: 'refs/heads/main',
            buildSignerURI: workflow,
            buildSignerDigest: sha,
            buildConfigURI: workflow,
            buildConfigDigest: sha,
            runnerEnvironment: 'github-hosted',
            buildTrigger: 'workflow_dispatch',
            runInvocationURI: `${repo}/actions/runs/42/attempts/1`,
          },
        },
        statement: {
          _type: 'https://in-toto.io/Statement/v1',
          predicateType: predicate,
          subject: [{ name: subject.name, digest: { sha256: subject.digest } }],
        },
      },
    },
  ];
}

test('verified signature metadata must independently bind repository, signer, ref, SHA, predicate, subject and attempt', () => {
  const subject = { name: IMAGE, digest: imageDigest.slice(7) };
  const invoke = result => verifyInvocation(result, producer, subject, SLSA);
  assert.doesNotThrow(() => invoke(resultFor(subject, SLSA)));
  for (const [key, value] of Object.entries({
    issuer: 'https://example.invalid',
    sourceRepositoryURI: 'https://github.com/other/repo',
    buildSignerURI: 'https://github.com/interdomestik/interdomestik/other.yml',
    buildConfigDigest: '5'.repeat(40),
    sourceRepositoryDigest: '5'.repeat(40),
    sourceRepositoryRef: 'refs/heads/other',
    runnerEnvironment: 'self-hosted',
    runInvocationURI: 'https://github.com/interdomestik/interdomestik/actions/runs/42/attempts/2',
  })) {
    const changed = resultFor(subject, SLSA);
    changed[0].verificationResult.signature.certificate[key] = value;
    assert.throws(() => invoke(changed), /ARTIFACT_ATTESTATION_REFUSED/u, key);
  }
  assert.throws(
    () => invoke(resultFor({ ...subject, digest: '6'.repeat(64) }, SLSA)),
    /ARTIFACT_ATTESTATION_REFUSED/u
  );
  assert.throws(
    () => invoke(resultFor(subject, 'https://invalid.test/predicate')),
    /ARTIFACT_ATTESTATION_REFUSED/u
  );
  assert.throws(
    () => invoke([...resultFor(subject, SLSA), ...resultFor(subject, SLSA)]),
    /ARTIFACT_ATTESTATION_REFUSED/u
  );
});

test('verified evidence binds a genuine W7a-2a signature only with matching independent expectations', t => {
  const root = mkdtempSync(join(tmpdir(), 'release-provenance-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, 'output');
  mkdirSync(output);
  writeFileSync(join(output, 'route.js'), 'built bytes');
  const inventory = buildInventory(output, stamp, imageDigest, producer);
  for (const [name] of BUNDLES) writeFileSync(join(root, name), 'retained bundle fixture');
  const parameters = { evidence: root, producer, stamp, inventory, imageDigest };
  const verifier = (path, _bundle, predicate) =>
    resultFor(
      path.startsWith('oci://')
        ? { name: IMAGE, digest: imageDigest.slice(7) }
        : { name: 'inventory.json', digest: sha256(inventory.bytes) },
      predicate
    );
  const provenance = verifiedProvenance(parameters, verifier);
  const fields = {
    door: new URL(stamp.origin).hostname,
    environment: stamp.environment,
    commitSha: stamp.commitSha,
    buildId: stamp.buildId,
    imageDigest,
    buildDigest: inventory.buildDigest,
    configSha256: stamp.configSha256,
    provenanceSha256: provenance.sha256,
    deploymentId: 'dpl_observed',
    hostname: 'observed.vercel.app',
    teamId: 'team_observed',
    projectId: 'prj_observed',
  };
  const expected = {
    record: makeRecord(fields),
    origin: stamp.origin,
    firstRelease: true,
    doorKey: doorSigner.key.split(' ', 2).join(' '),
    revokedSha256: [],
  };
  const signed = signedRecord(encode(makeRecord(fields)));
  assert.equal(authenticateRecord(signed, expected).record.buildId, stamp.buildId);
  const baseline = makeRecord();
  for (const key of Object.keys(fields)) {
    assert.throws(
      () =>
        authenticateRecord(signed, {
          ...expected,
          record: {
            ...expected.record,
            [key]: baseline[key] === fields[key] ? 'invalid' : baseline[key],
          },
        }),
      undefined,
      key
    );
  }
  rmSync(join(root, 'inventory.bundle'));
  assert.throws(() => verifiedProvenance(parameters, verifier));
});
