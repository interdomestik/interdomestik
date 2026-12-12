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
