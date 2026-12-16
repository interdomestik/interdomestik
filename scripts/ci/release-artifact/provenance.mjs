import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DIGEST, matches } from '../migration-phase/proof.mjs';
import { fileHash, readBounded, verifyInventory, writeInventory } from './artifact.mjs';
import { producerIdentity, releaseStamp } from './build.mjs';
import { profileFromEnv } from './config.mjs';
import { assertApproval, preparationReceipt, REF, REPOSITORY, WORKFLOW } from './dispatch.mjs';
import { encode, sha256 } from '../release-identity/entry.mjs';
import { codeOf } from '../release-identity/errors.mjs';
import { ghBinary } from './gh-binary.mjs';
import { inspectPackagedHealth } from './inspect-build.mjs';
import { artifactPath, runnerPath } from './paths.mjs';
import { check } from '../release-identity/schema.mjs';

export const IMAGE = `ghcr.io/${REPOSITORY}`;
export const SLSA = 'https://slsa.dev/provenance/v1';
export const SPDX = 'https://spdx.dev/Document/v2.3';
export const BUNDLES = [
  ['image-provenance.bundle', SLSA],
  ['image-sbom.bundle', SPDX],
  ['inventory.bundle', SLSA],
];
const IN_TOTO = 'https://in-toto.io/Statement/v1';
const REFUSED = 'ARTIFACT_ATTESTATION_REFUSED';

export function verifyInvocation(result, expected, subject, predicate) {
  check(Array.isArray(result) && result.length === 1, REFUSED);
  const { signature, statement } = result[0]?.verificationResult ?? {};
  const cert = signature?.certificate;
  const repo = `https://github.com/${REPOSITORY}`;
  const workflow = `${repo}/${WORKFLOW}@${REF}`;
  check(
    cert?.issuer === 'https://token.actions.githubusercontent.com' &&
      cert.sourceRepositoryURI === repo &&
      cert.sourceRepositoryDigest === expected.workflowSha &&
      cert.sourceRepositoryRef === REF &&
      cert.buildSignerURI === workflow &&
      cert.buildSignerDigest === expected.workflowSha &&
      cert.buildConfigURI === workflow &&
      cert.buildConfigDigest === expected.workflowSha &&
      cert.buildTrigger === 'workflow_dispatch' &&
      cert.runnerEnvironment === 'github-hosted' &&
      cert.runInvocationURI ===
        `${repo}/actions/runs/${expected.runId}/attempts/${expected.runAttempt}`,
    REFUSED
  );
  check(
    statement?._type === IN_TOTO &&
      statement.predicateType === predicate &&
      Array.isArray(statement.subject) &&
      statement.subject.length === 1 &&
      statement.subject[0]?.name === subject.name &&
      statement.subject[0]?.digest?.sha256 === subject.digest,
    REFUSED
  );
}

function verifyWithGh(path, bundle, predicate, producer) {
  return JSON.parse(
    execFileSync(
      ghBinary(REFUSED),
      [
        'attestation',
        'verify',
        path,
        '--repo',
        REPOSITORY,
        '--bundle',
        bundle,
        '--source-digest',
        producer.workflowSha,
        '--source-ref',
        REF,
        '--signer-workflow',
        `github.com/${REPOSITORY}/${WORKFLOW}`,
        '--signer-digest',
        producer.workflowSha,
        '--predicate-type',
        predicate,
        '--deny-self-hosted-runners',
        '--format',
        'json',
      ],
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    )
  );
}

export function verifiedProvenance(
  { evidence, producer, stamp, inventory, imageDigest },
  verify = verifyWithGh
) {
  check(matches(DIGEST, imageDigest), REFUSED);
  const image = { name: IMAGE, digest: imageDigest.slice('sha256:'.length) };
  const file = { name: 'inventory.json', digest: sha256(inventory.bytes) };
  const digests = {};
  for (const [name, predicate] of BUNDLES) {
    const bundle = artifactPath(evidence, name, REFUSED);
    const bytes = readBounded(bundle, 32 * 1024 * 1024);
    const fileSubject = name === 'inventory.bundle';
    const path = fileSubject
      ? artifactPath(evidence, 'inventory.json', REFUSED)
      : `oci://${IMAGE}@${imageDigest}`;
    verifyInvocation(
      verify(path, bundle, predicate, producer),
      producer,
      fileSubject ? file : image,
      predicate
    );
    check(fileHash(bundle) === sha256(bytes), REFUSED);
    digests[name] = sha256(bytes);
  }
  const bytes = encode({
    version: 1,
    producer,
    stamp,
    imageDigest,
    buildDigest: inventory.buildDigest,
    manifestSha256: sha256(inventory.manifest),
    configSha256: stamp.configSha256,
    bundles: digests,
  });
  return { bytes, sha256: sha256(bytes) };
}

export function applyEvidence(mode, outputDir, evidenceDir, env) {
  const receipt = preparationReceipt(env);
  assertApproval(receipt, env);
  const profile = profileFromEnv(env);
  const stamp = releaseStamp(receipt, env.RELEASE_CONFIG_SHA256, env.RELEASE_BUILD_ID);
  const producer = producerIdentity(receipt, stamp.buildId);
  const imageDigest = env.RELEASE_IMAGE_DIGEST;
  const output = runnerPath(outputDir, REFUSED);
  const evidence = runnerPath(evidenceDir, REFUSED);
  const health = artifactPath(output, 'functions/api/health.func', REFUSED, 'follow');
  const file = artifactPath(evidence, 'inventory.json', REFUSED);
  const configFile = artifactPath(evidence, 'configuration.json', REFUSED);
  const producerFile = artifactPath(evidence, 'producer.json', REFUSED);
  const provenanceFile = artifactPath(evidence, 'provenance.json', REFUSED);
  const configuration = encode(profile);
  const invocation = encode({ producer, scopeSha256: env.RELEASE_SCOPE_SHA256 });
  if (mode === 'inventory') {
    inspectPackagedHealth(health, stamp, profile.vercel);
    inspectPackagedHealth(runnerPath(env.RELEASE_IMAGE_HEALTH, REFUSED), stamp, profile.docker);
    writeFileSync(configFile, configuration, { flag: 'wx', mode: 0o600 });
    writeFileSync(producerFile, invocation, { flag: 'wx', mode: 0o600 });
    const result = writeInventory(output, file, stamp, imageDigest, producer);
    return `output_digest=${result.buildDigest}\n`;
  }
  check(mode === 'signing-evidence' || mode === 'verify-consumer', REFUSED);
  check(readBounded(configFile, 16_384).equals(configuration), REFUSED);
  check(readBounded(producerFile, 16_384).equals(invocation), REFUSED);
  const inventory = verifyInventory(output, file, stamp, imageDigest, producer);
  check(inventory.buildDigest === env.RELEASE_OUTPUT_DIGEST, REFUSED);
  const provenance = verifiedProvenance({ evidence, producer, stamp, inventory, imageDigest });
  if (mode === 'signing-evidence') {
    writeFileSync(provenanceFile, provenance.bytes, { flag: 'wx', mode: 0o600 });
    return `provenance_sha256=${provenance.sha256}\n`;
  }
  check(readBounded(provenanceFile, 16_384).equals(provenance.bytes), REFUSED);
  check(env.RELEASE_PROVENANCE_SHA256 === provenance.sha256, REFUSED);
  inspectPackagedHealth(health, stamp, profile.vercel);
  return 'ARTIFACT_VERIFIED\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [mode, output, evidence, ...extra] = process.argv.slice(2);
    check(output && evidence && extra.length === 0, REFUSED);
    process.stdout.write(applyEvidence(mode, output, evidence, process.env));
  } catch (error) {
    console.error(codeOf(error));
    process.exitCode = 1;
  }
}
