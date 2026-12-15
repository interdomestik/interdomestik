import { HEX, ID, matches, object } from '../migration-phase/proof.mjs';
import { encode, sha256 } from './entry.mjs';
import { MAX_SIGNED_BYTES, check, exact, positive } from './schema.mjs';
import { canonical, parseBytes } from './strict-json.mjs';

const SAFEGUARDS = [
  'writerContractSha256',
  'grants',
  'configSha256',
  'ingressPolicySha256',
  'serviceClosures',
];
const JOURNAL_TAG = /^(\d{4})_[a-z0-9_-]+$/u;

export const ledgerDigest = entries => sha256(JSON.stringify(entries));

export function validateMigrationJournal(journal) {
  const code = 'MIGRATION_JOURNAL_INVALID';
  const { entries, contracts, journalSha256, registrySha256 } = journal ?? {};
  check(matches(HEX, journalSha256) && matches(HEX, registrySha256), code);
  check(Array.isArray(entries) && entries.length > 0 && entries.length <= 10_000, code);
  for (const [idx, entry] of entries.entries()) {
    exact(entry, ['tag', 'idx', 'when', 'hash'], code);
    const tag = typeof entry.tag === 'string' && JOURNAL_TAG.exec(entry.tag);
    check(
      tag &&
        Number(tag[1]) === idx &&
        entry.idx === idx &&
        positive(entry.when) &&
        matches(HEX, entry.hash),
      code
    );
  }
  check(Array.isArray(contracts), code);
  let last = -1;
  for (const idx of contracts) {
    check(
      positive(idx) &&
        idx > last + 1 &&
        idx < entries.length &&
        entries[idx].tag.endsWith('_contract') &&
        entries[idx - 1].tag.endsWith('_expand'),
      code
    );
    last = idx;
  }
}

export function checkObservedLedger(ledger, journal) {
  check(ledger?.status === 'established' && Array.isArray(ledger.entries), 'LEDGER_UNESTABLISHED');
  const count = ledger.entries.length;
  check(count <= journal.entries.length, 'LEDGER_MISMATCH');
  const sha256 = ledgerDigest(ledger.entries);
  check(sha256 === ledgerDigest(journal.entries.slice(0, count)), 'LEDGER_MISMATCH');
  return { count, sha256 };
}

function evidenceMap(map, code) {
  check(object(map), code);
  const evidence = Object.entries(map);
  check(
    evidence.length > 0 && evidence.every(([id, hash]) => matches(ID, id) && matches(HEX, hash)),
    code
  );
}

function validateSafeguards(value, code) {
  exact(value, SAFEGUARDS, code);
  for (const key of ['writerContractSha256', 'configSha256', 'ingressPolicySha256'])
    check(matches(HEX, value[key]), code);
  evidenceMap(value.grants, code);
  evidenceMap(value.serviceClosures, code);
}

export function checkSafeguards(required, observed, configSha256) {
  validateSafeguards(required, 'SAFEGUARDS_REQUIRED');
  validateSafeguards(observed, 'SAFEGUARDS_INCOMPLETE');
  check(
    required.configSha256 === configSha256 && canonical(required) === canonical(observed),
    'SAFEGUARDS_MISMATCH'
  );
}

function parseCompatibility(raw, commitment) {
  const code = 'COMPATIBILITY_SHAPE_INVALID';
  check(
    Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= MAX_SIGNED_BYTES,
    'COMPATIBILITY_MISSING_OR_SIZE'
  );
  const bytes = Buffer.from(raw);
  check(sha256(bytes) === commitment, 'COMPATIBILITY_COMMITMENT_MISMATCH');
  const evidence = exact(
    parseBytes(bytes, 'COMPATIBILITY', MAX_SIGNED_BYTES),
    [
      'version',
      'identitySha256',
      'predecessorRecordSha256',
      'journalSha256',
      'interval',
      'safeguards',
    ],
    code
  );
  check(evidence.version === 1, code);
  for (const key of ['identitySha256', 'predecessorRecordSha256', 'journalSha256'])
    check(matches(HEX, evidence[key]), code);
  const { minCount, maxCount, orderedHashes } = exact(
    evidence.interval,
    ['minCount', 'maxCount', 'orderedHashes'],
    code
  );
  check(
    positive(minCount) &&
      positive(maxCount) &&
      minCount <= maxCount &&
      Array.isArray(orderedHashes) &&
      orderedHashes.length === maxCount - minCount &&
      orderedHashes.every(hash => matches(HEX, hash)),
    code
  );
  validateSafeguards(evidence.safeguards, 'COMPATIBILITY_SAFEGUARDS_INCOMPLETE');
  check(encode(evidence).equals(bytes), 'COMPATIBILITY_NONCANONICAL');
  return evidence;
}

export function checkCompatibility(bytes, { successor, predecessor, journal, count, safeguards }) {
  const evidence = parseCompatibility(bytes, successor.record.compatibilitySha256);
  check(
    evidence.identitySha256 === successor.identitySha256 &&
      evidence.predecessorRecordSha256 === predecessor.target.doorRecordSha256 &&
      evidence.journalSha256 === journal.journalSha256,
    'COMPATIBILITY_IDENTITY_MISMATCH'
  );
  const { minCount, maxCount, orderedHashes } = evidence.interval;
  const priorCount = predecessor.record.ledgerCount;
  check(
    minCount >= priorCount &&
      maxCount <= successor.record.ledgerCount &&
      count >= minCount &&
      count <= maxCount &&
      ledgerDigest(journal.entries.slice(0, priorCount)) === predecessor.record.ledgerSha256 &&
      orderedHashes.every((hash, index) => hash === journal.entries[minCount + index].hash),
    'COMPATIBILITY_INTERVAL_MISMATCH'
  );
  check(
    canonical(evidence.safeguards) === canonical(safeguards),
    'COMPATIBILITY_SAFEGUARDS_MISMATCH'
  );
}
