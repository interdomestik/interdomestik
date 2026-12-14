import * as proof from '../migration-phase/proof.mjs';
import { encode, sha256 } from './entry.mjs';
import { checkEnvelopeWindow, parseEnvelope } from './envelope.mjs';
import * as schema from './schema.mjs';
import { verifyDoorRecordSignature, verifyEnvelopeSignature } from './sshsig.mjs';
import { parseBytes } from './strict-json.mjs';

const { HEX, ID, matches } = proof;
const { check, exact, positive } = schema;
const SCOPE = ['environment', 'teamId', 'projectId', 'door', 'storeId'];
const FORMATS = {
  teamId: ID,
  projectId: ID,
  door: schema.DOOR,
  storeId: ID,
  commitSha: proof.COMMIT,
  buildId: ID,
  deploymentId: proof.DEPLOY_ID,
  hostname: proof.DEPLOY_HOST,
  imageDigest: proof.DIGEST,
  buildDigest: proof.DIGEST,
  configSha256: HEX,
  provenanceSha256: HEX,
  journalSha256: HEX,
  registrySha256: HEX,
  ledgerSha256: HEX,
};
const KEYS = [
  'version',
  'environment',
  ...Object.keys(FORMATS),
  'ledgerCount',
  'predecessorRecordSha256',
  'compatibilitySha256',
];
const ORIGINS = {
  staging: 'https://staging.interdomestik.com',
  production: 'https://interdomestik.com',
};

function copy(bytes, limit, code) {
  check(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limit, code);
  // Buffer.alloc owns its memory; Buffer.from may share a pooled ArrayBuffer with caller buffers.
  const owned = Buffer.alloc(bytes.length);
  bytes.copy(owned);
  return owned;
}

function snapshot(bytes, signature) {
  return {
    bytes: copy(bytes, schema.MAX_SIGNED_BYTES, 'SIGNED_BYTES_MISSING_OR_SIZE'),
    signature: copy(signature, schema.MAX_SIGNATURE_BYTES, 'SIGNATURE_MISSING_OR_SIZE'),
  };
}

function parseRecord(bytes) {
  const code = 'RECORD_SHAPE_INVALID';
  const record = exact(parseBytes(bytes, 'RECORD', schema.MAX_SIGNED_BYTES), KEYS, code);
  check(record.version === 1 && schema.ENVIRONMENTS.includes(record.environment), code);
  check(positive(record.ledgerCount), code);
  for (const [key, pattern] of Object.entries(FORMATS)) check(matches(pattern, record[key]), code);
  const { predecessorRecordSha256: prior, compatibilitySha256: commitment } = record;
  check(
    (prior === null && commitment === null) || (matches(HEX, prior) && matches(HEX, commitment)),
    code
  );
  check(encode(record).equals(bytes), 'RECORD_NONCANONICAL');
  return record;
}

function checkExpectations(record, expected) {
  const code = 'RECORD_EXPECTATION_MISMATCH';
  exact(expected.record, KEYS, code);
  for (const key of KEYS) check(record[key] === expected.record[key], code);
  const firstRelease = record.predecessorRecordSha256 === null;
  check(expected.firstRelease === firstRelease, 'RECORD_HISTORY_MISMATCH');
  const origin = `https://${record.door}`;
  check(origin === expected.origin, 'RECORD_ORIGIN_MISMATCH');
  check(!matches(proof.DEPLOY_HOST, record.door), 'RECORD_ORIGIN_MISMATCH');
  if (record.environment !== 'scratch')
    check(origin === ORIGINS[record.environment], 'RECORD_ORIGIN_MISMATCH');
}

function checkRevocations(revoked, ...digests) {
  check(Array.isArray(revoked), 'REVOCATIONS_INVALID');
  for (const hash of revoked) {
    check(matches(HEX, hash), 'REVOCATIONS_INVALID');
    check(!digests.includes(hash), 'MATERIAL_REVOKED');
  }
}

function authenticate({ bytes, signature }, expected) {
  check(proof.object(expected), 'RECORD_EXPECTATIONS_REQUIRED');
  verifyDoorRecordSignature(bytes, signature, expected.doorKey);
  const record = parseRecord(bytes);
  checkExpectations(record, expected);
  const identity = { ...record };
  delete identity.compatibilitySha256;
  const identitySha256 = sha256(encode(identity));
  const doorRecordSha256 = sha256(bytes);
  checkRevocations(expected.revokedSha256, identitySha256, doorRecordSha256);
  const { deploymentId, configSha256 } = record;
  return { record, identitySha256, target: { doorRecordSha256, deploymentId, configSha256 } };
}

// A retained record has its own signature independent of the lifetime of an old authorization.
export function authenticateRecord(material, expected) {
  return authenticate(snapshot(material?.recordBytes, material?.recordSignature), expected);
}

function compareTarget(actual, wanted, code) {
  check(actual.doorRecordSha256 === wanted.doorRecordSha256, code);
  check(actual.deploymentId === wanted.deploymentId, code);
  check(actual.configSha256 === wanted.configSha256, code);
}

function checkAuthorization(envelope, bound, { now, action, target }) {
  check(positive(now), 'ENVELOPE_TIME_INVALID');
  checkEnvelopeWindow(envelope, now);
  check(['contract', 'verify', 'restore'].includes(envelope.action), 'ACTION_NOT_ALLOWED');
  check(envelope.action === action, 'ENVELOPE_ACTION_MISMATCH');
  const { record } = bound;
  for (const key of SCOPE) check(envelope[key] === record[key], 'ENVELOPE_SCOPE_MISMATCH');
  schema.target(target, 'EXPECTED_TARGET_INVALID');
  compareTarget(bound.target, target, 'EXPECTED_TARGET_MISMATCH');
  compareTarget(envelope.target, bound.target, 'TARGET_MISMATCH');
  if (envelope.action === 'contract') {
    const deployment = envelope.deployment;
    check(deployment.id === record.deploymentId, 'DEPLOYMENT_MISMATCH');
    for (const key of ['hostname', 'imageDigest', 'buildDigest'])
      check(deployment[key] === record[key], 'DEPLOYMENT_MISMATCH');
  }
}

// Always start from signed bytes, even when the caller has already authenticated a record.
export function bindRecord(material, expected) {
  const signedRecord = snapshot(material?.recordBytes, material?.recordSignature);
  const { bytes, signature } = snapshot(material?.envelopeBytes, material?.envelopeSignature);
  const bound = authenticate(signedRecord, expected);
  verifyEnvelopeSignature(bytes, signature, expected.phaseKey);
  const envelope = parseEnvelope(bytes);
  const authSha256 = sha256(bytes);
  checkRevocations(expected.revokedSha256, authSha256);
  checkAuthorization(envelope, bound, expected);
  return { status: 'RECORD_BOUND', ...bound, envelope, authSha256 };
}
