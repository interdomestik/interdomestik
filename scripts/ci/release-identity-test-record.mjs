import { encode, sha256 } from './release-identity/entry.mjs';
import { DOOR_NAMESPACE } from './release-identity/sshsig.mjs';
import {
  IDENTITY,
  doorSigner,
  envelope,
  hex,
  sign,
  signer,
} from './release-identity-test-support.mjs';

const pin = source => source.key.split(' ', 2).join(' ');

export function makeRecord(fields = {}) {
  return {
    version: 1,
    ...IDENTITY,
    teamId: 'team_scratch',
    projectId: 'prj_scratch',
    commitSha: 'a'.repeat(40),
    buildId: 'build-71',
    deploymentId: 'dpl_releaseA',
    hostname: 'release-a.vercel.app',
    imageDigest: `sha256:${hex('1')}`,
    buildDigest: `sha256:${hex('2')}`,
    configSha256: hex('3'),
    provenanceSha256: hex('4'),
    journalSha256: hex('5'),
    registrySha256: hex('6'),
    ledgerCount: 127,
    ledgerSha256: hex('7'),
    predecessorRecordSha256: null,
    compatibilitySha256: null,
    ...fields,
  };
}

// Independent encoding oracle for the flat v1 record and its immutable subset.
export const recordDigest = value =>
  sha256(
    JSON.stringify(
      value,
      Object.keys(value).toSorted((a, b) => (a < b ? -1 : Number(a > b)))
    )
  );

export function recordTarget(record) {
  return {
    doorRecordSha256: recordDigest(record),
    deploymentId: record.deploymentId,
    configSha256: record.configSha256,
  };
}

export function signedRecord(recordBytes) {
  return { recordBytes, recordSignature: doorSigner.sign(recordBytes, DOOR_NAMESPACE) };
}

export function signedEnvelope(value) {
  const { bytes, signature } = sign(value);
  return { envelopeBytes: bytes, envelopeSignature: signature };
}

// The trusted plan is separate from both signed messages. A substitution can change the entire
// supplied deployment and its authorization without changing any expectation.
export function recordFixture(w, { action = 'verify', planned = {}, supplied = {} } = {}) {
  const record = makeRecord(planned);
  const candidate = makeRecord({ ...planned, ...supplied });
  const authorization = envelope(w, { action, fields: { target: recordTarget(candidate) } });
  if (action === 'contract') {
    const { deploymentId, hostname, imageDigest, buildDigest } = candidate;
    Object.assign(authorization.deployment, {
      id: deploymentId,
      hostname,
      imageDigest,
      buildDigest,
    });
  }
  return {
    authorization,
    material: { ...signedRecord(encode(candidate)), ...signedEnvelope(authorization) },
    expected: {
      record,
      firstRelease: record.predecessorRecordSha256 === null,
      origin: 'https://door.scratch.test',
      doorKey: pin(doorSigner),
      phaseKey: pin(signer),
      revokedSha256: [],
      target: recordTarget(record),
      action,
      now: Date.now(),
    },
  };
}
