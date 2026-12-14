import {
  DEPLOY_HOST,
  DEPLOY_ID,
  DIGEST,
  HEX,
  ID,
  matches,
  object,
} from '../migration-phase/proof.mjs';
import { byCodeUnit, fail } from './errors.mjs';

export const STATES = Object.freeze(['closed', 'fenced', 'verified', 'open']);
export const ACTIONS = Object.freeze(['fence', 'contract', 'verify', 'restore', 'open']);
export const ENVIRONMENTS = Object.freeze(['staging', 'production', 'scratch']);
export const DOOR = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/u;
export const GENESIS = '0'.repeat(64);
// Limits shared by the envelope, the journal entries and the claim, so that the largest recovery
// the writer can ever need is also the largest one the reader and publisher accept. A resolving
// fence names at most MAX_UNRESOLVED generations; its begin entry (worst case about 10 KiB with
// every field at its maximum) fits MAX_ENTRY_BYTES, and so does its signed envelope.
export const MAX_UNRESOLVED = 32;
export const MAX_ENTRY_BYTES = 16_384;
export const MAX_SIGNED_BYTES = 16_384;
export const MAX_SIGNATURE_BYTES = 4096;
export const MAX_JOURNAL_ENTRIES = 4096;
const DEPLOYMENT_ID = /^dpl_[a-zA-Z0-9]{1,64}$/u;

export const check = (condition, code) => {
  if (!condition) fail(code);
};
export const positive = value => Number.isSafeInteger(value) && value > 0;

export function exact(value, keys, code) {
  check(object(value), code);
  const actual = Object.keys(value).sort(byCodeUnit);
  const wanted = [...keys].sort(byCodeUnit);
  check(actual.length === wanted.length && actual.every((key, i) => key === wanted[i]), code);
  return value;
}

export function target(value, code) {
  exact(value, ['doorRecordSha256', 'deploymentId', 'configSha256'], code);
  check(matches(HEX, value.doorRecordSha256) && matches(HEX, value.configSha256), code);
  check(matches(DEPLOYMENT_ID, value.deploymentId), code);
}

export function idList(value, code) {
  check(Array.isArray(value) && value.length <= 64 && value.every(id => matches(ID, id)), code);
}

export function drain(value, fenceId) {
  const code = 'ENVELOPE_DRAIN_INVALID';
  exact(
    value,
    [
      'evidenceSha256',
      'fenceId',
      'webEndpoints',
      'workers',
      'schedulers',
      'queues',
      'outstandingWrites',
      'inFlightTransactions',
      'preparedTransactions',
    ],
    code
  );
  check(matches(HEX, value.evidenceSha256) && value.fenceId === fenceId, code);
  check(
    value.outstandingWrites === 0 &&
      value.inFlightTransactions === 0 &&
      value.preparedTransactions === 0,
    code
  );
  for (const key of ['webEndpoints', 'workers', 'schedulers', 'queues']) idList(value[key], code);
}

export function deployment(value) {
  const code = 'ENVELOPE_DEPLOYMENT_INVALID';
  exact(
    value,
    ['id', 'hostname', 'imageDigest', 'buildDigest', 'aliasUid', 'aliasUpdatedAt'],
    code
  );
  check(
    matches(DEPLOY_ID, value.id) &&
      matches(DEPLOY_HOST, value.hostname) &&
      matches(DIGEST, value.imageDigest) &&
      matches(DIGEST, value.buildDigest) &&
      matches(ID, value.aliasUid) &&
      positive(value.aliasUpdatedAt),
    code
  );
}

export function resolveItem(item) {
  const code = 'ENVELOPE_RESOLVES_INVALID';
  check(object(item), code);
  const keys = Object.keys(item).includes('manifestSha256')
    ? ['generation', 'beginSha256', 'authSha256', 'manifestSha256']
    : ['generation', 'beginSha256', 'authSha256'];
  exact(item, keys, code);
  check(positive(item.generation), code);
  check(matches(HEX, item.beginSha256) && matches(HEX, item.authSha256), code);
  check(item.manifestSha256 === undefined || matches(HEX, item.manifestSha256), code);
}
