import { HEX, ID, matches, object } from '../migration-phase/proof.mjs';
import { fail } from './errors.mjs';
import { parseBytes } from './strict-json.mjs';
import {
  ACTIONS,
  DOOR,
  ENVIRONMENTS,
  STATES,
  check,
  deployment,
  drain,
  exact,
  positive,
  resolveItem,
} from './schema.mjs';

const MAX_WINDOW_MS = 10 * 60_000;
const COMMON = [
  'version',
  'action',
  'environment',
  'teamId',
  'projectId',
  'door',
  'storeId',
  'generation',
  'priorState',
  'priorHeadSha256',
  'target',
  'alias',
  'fenceId',
  'attempt',
  'observedAt',
  'expiresAt',
  'continuity',
];
const EXTRA = Object.freeze({
  fence: ['drain', 'resolves'],
  contract: ['manifestSha256', 'deployment', 'drain'],
  verify: [],
  restore: ['viaDoorRecordSha256'],
  open: ['releaseEvidenceSha256'],
});

const DEPLOYMENT_ID = /^dpl_[a-zA-Z0-9]{1,64}$/u;

function validateTarget(value) {
  const code = 'ENVELOPE_SHAPE_INVALID';
  exact(value.target, ['doorRecordSha256', 'deploymentId', 'configSha256'], code);
  check(matches(HEX, value.target.doorRecordSha256), code);
  check(matches(HEX, value.target.configSha256), code);
  check(matches(DEPLOYMENT_ID, value.target.deploymentId), code);
  exact(value.alias, ['uid', 'updatedAt', 'deploymentId'], code);
  check(matches(ID, value.alias.uid) && positive(value.alias.updatedAt), code);
  check(matches(DEPLOYMENT_ID, value.alias.deploymentId), code);
}

function validateContinuity(value) {
  const code = 'ENVELOPE_CONTINUITY_INVALID';
  const keys = ['fenceId', 'writersInventorySha256', 'exclusionEvidenceSha256'];
  const c = exact(value.continuity, [...keys, 'exclusiveFrom', 'exclusiveUntil'], code);
  check(c.fenceId === value.fenceId, code);
  check(matches(HEX, c.writersInventorySha256) && matches(HEX, c.exclusionEvidenceSha256), code);
  check(positive(c.exclusiveFrom) && c.exclusiveUntil > c.exclusiveFrom, code);
}

function validateWindow(value) {
  const code = 'ENVELOPE_WINDOW_INVALID';
  check(positive(value.observedAt) && value.expiresAt > value.observedAt, code);
  check(value.expiresAt - value.observedAt <= MAX_WINDOW_MS, code);
  check(value.observedAt >= value.alias.updatedAt, code);
}

function validateExtras(value) {
  const code = 'ENVELOPE_SHAPE_INVALID';
  if ('drain' in value) drain(value.drain, value.fenceId);
  if ('deployment' in value) deployment(value.deployment);
  if ('manifestSha256' in value) check(matches(HEX, value.manifestSha256), code);
  if ('resolves' in value) {
    check(
      Array.isArray(value.resolves) && value.resolves.length <= 64,
      'ENVELOPE_RESOLVES_INVALID'
    );
    value.resolves.forEach(resolveItem);
  }
  if ('viaDoorRecordSha256' in value)
    check(value.viaDoorRecordSha256 === null || matches(HEX, value.viaDoorRecordSha256), code);
  if ('releaseEvidenceSha256' in value) check(matches(HEX, value.releaseEvidenceSha256), code);
}

// Shape only. Every provider-facing field is validated here for form; the live comparison of
// those fields belongs to the integration that has a provider to read.
export function validateEnvelope(value) {
  const code = 'ENVELOPE_SHAPE_INVALID';
  check(object(value) && ACTIONS.includes(value.action), code);
  exact(value, [...COMMON, ...EXTRA[value.action]], code);
  check(value.version === 2 && ENVIRONMENTS.includes(value.environment), code);
  check(matches(ID, value.teamId) && matches(ID, value.projectId), code);
  check(matches(DOOR, value.door) && matches(ID, value.storeId), code);
  check(positive(value.generation) && STATES.includes(value.priorState), code);
  check(matches(HEX, value.priorHeadSha256) && matches(HEX, value.attempt), code);
  check(matches(ID, value.fenceId), code);
  validateTarget(value);
  validateContinuity(value);
  validateWindow(value);
  validateExtras(value);
  return value;
}

export function checkEnvelopeWindow(envelope, now) {
  if (envelope.observedAt > now || envelope.expiresAt <= now) fail('ENVELOPE_EXPIRED');
}

export const parseEnvelope = raw => validateEnvelope(parseBytes(raw, 'ENVELOPE'));
