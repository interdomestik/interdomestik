import { createHash } from 'node:crypto';
import { HEX, ID, matches, object } from '../migration-phase/proof.mjs';
import { fail } from './errors.mjs';
import { canonical, parseBytes } from './strict-json.mjs';
import {
  ACTIONS,
  DOOR,
  ENVIRONMENTS,
  STATES,
  check,
  exact,
  positive,
  resolveItem,
  target,
  MAX_ENTRY_BYTES,
  MAX_UNRESOLVED,
} from './schema.mjs';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const CODE = /^[A-Z][A-Z0-9_]{2,63}$/u;
const OUTCOMES = new Set(['committed', 'refused', 'uncertain', 'abandoned']);
const RESULTS = new Set(['at-expand', 'verified-committed']);
const POSITIONS = new Set(['at-expand', 'unestablished']);
const BEGIN_KEYS = [
  'version',
  'kind',
  'generation',
  'storeId',
  'door',
  'environment',
  'action',
  'fenceId',
  'authSha256',
  'priorHeadSha256',
  'priorState',
  'resolves',
  'manifestSha256',
  'target',
];
const END_KEYS = [
  'version',
  'kind',
  'generation',
  'beginSha256',
  'outcome',
  'code',
  'resolvedBy',
  'resolved',
  'ledgerPosition',
];

export const encode = entry => Buffer.from(canonical(entry));

export function beginEntry(envelope, authSha256) {
  return {
    version: 1,
    kind: 'begin',
    generation: envelope.generation,
    storeId: envelope.storeId,
    door: envelope.door,
    environment: envelope.environment,
    action: envelope.action,
    fenceId: envelope.fenceId,
    authSha256,
    priorHeadSha256: envelope.priorHeadSha256,
    priorState: envelope.priorState,
    resolves: envelope.resolves ?? [],
    manifestSha256: envelope.manifestSha256 ?? null,
    // The signed release identity this generation was contracted for. Recovery restores it from
    // here, and the next verification must match it.
    target: {
      doorRecordSha256: envelope.target.doorRecordSha256,
      deploymentId: envelope.target.deploymentId,
      configSha256: envelope.target.configSha256,
    },
  };
}

export function endEntry(begin, beginSha256, fields) {
  return {
    version: 1,
    kind: 'end',
    generation: begin.generation,
    beginSha256,
    outcome: fields.outcome,
    code: fields.code ?? null,
    resolvedBy: fields.resolvedBy ?? null,
    resolved: fields.resolved ?? [],
    ledgerPosition: fields.ledgerPosition ?? null,
  };
}

function validateBegin(entry) {
  const code = 'JOURNAL_ENTRY_INVALID';
  exact(entry, BEGIN_KEYS, code);
  check(ACTIONS.includes(entry.action) && STATES.includes(entry.priorState), code);
  check(ENVIRONMENTS.includes(entry.environment) && matches(DOOR, entry.door), code);
  check(matches(ID, entry.storeId) && matches(ID, entry.fenceId), code);
  check(matches(HEX, entry.authSha256) && matches(HEX, entry.priorHeadSha256), code);
  check(Array.isArray(entry.resolves) && entry.resolves.length <= MAX_UNRESOLVED, code);
  entry.resolves.forEach(resolveItem);
  target(entry.target, code);
  check(entry.manifestSha256 === null || matches(HEX, entry.manifestSha256), code);
  check((entry.action === 'contract') === (entry.manifestSha256 !== null), code);
  check(entry.action === 'fence' || entry.resolves.length === 0, code);
}

function validateEnd(entry) {
  const code = 'JOURNAL_ENTRY_INVALID';
  exact(entry, END_KEYS, code);
  check(OUTCOMES.has(entry.outcome) && matches(HEX, entry.beginSha256), code);
  check(entry.code === null || (typeof entry.code === 'string' && CODE.test(entry.code)), code);
  check(entry.resolvedBy === null || positive(entry.resolvedBy), code);
  check(entry.ledgerPosition === null || POSITIONS.has(entry.ledgerPosition), code);
  check(Array.isArray(entry.resolved) && entry.resolved.length <= MAX_UNRESOLVED, code);
  for (const item of entry.resolved) {
    exact(item, ['generation', 'contractResult', 'endSha256'], code);
    check(matches(HEX, item.endSha256), code);
    check(positive(item.generation), code);
    check(item.contractResult === null || RESULTS.has(item.contractResult), code);
  }
  const abandoned = entry.outcome === 'abandoned';
  check(abandoned === (entry.resolvedBy !== null), code);
  check(abandoned ? entry.resolvedBy > entry.generation : true, code);
  check(
    entry.outcome === 'committed' || entry.outcome === 'abandoned'
      ? entry.code === null
      : entry.code !== null,
    code
  );
  check(entry.outcome === 'committed' || entry.resolved.length === 0, code);
  check(entry.ledgerPosition === null || entry.outcome === 'refused', code);
}

// Strict, canonical-only parse of one stored entry; returns the entry and its content hash.
export function readEntry(name, bytes) {
  const entry = parseBytes(bytes, 'JOURNAL_ENTRY', MAX_ENTRY_BYTES);
  check(object(entry) && Buffer.compare(encode(entry), bytes) === 0, 'JOURNAL_ENTRY_INVALID');
  const [generation, kind] = name.split('.');
  check(entry.kind === kind && entry.generation === Number(generation), 'JOURNAL_ENTRY_INVALID');
  check(entry.version === 1 && positive(entry.generation), 'JOURNAL_ENTRY_INVALID');
  if (kind === 'begin') validateBegin(entry);
  else if (kind === 'end') validateEnd(entry);
  else fail('JOURNAL_ENTRY_INVALID');
  return { entry, sha256: sha256(bytes) };
}
