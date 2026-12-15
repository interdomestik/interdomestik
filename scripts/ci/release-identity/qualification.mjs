import { validateClaim } from './claim.mjs';
import {
  checkCompatibility,
  checkObservedLedger,
  checkSafeguards,
  ledgerDigest,
  validateMigrationJournal,
} from './compatibility.mjs';
import { codeOf } from './errors.mjs';
import { fold } from './fold.mjs';
import { authenticateRecord, bindRecord } from './record.mjs';
import { MAX_JOURNAL_ENTRIES, check, exact, positive } from './schema.mjs';
import { canonical } from './strict-json.mjs';

const SCOPE = ['environment', 'teamId', 'projectId', 'door', 'storeId'];
const HISTORY = ['current', 'predecessor', 'failedPromotion'];
const sameTarget = (left, right) => canonical(left.target) === canonical(right.target);
const eligible = (status, { target }) => ({ status, target });

function historyRecord(slot, { record, expected }) {
  check(slot?.expected && slot.material, 'HISTORY_REQUIRED');
  const { doorKey, origin, revokedSha256 } = expected;
  const historical = authenticateRecord(slot.material, {
    ...slot.expected,
    doorKey,
    origin,
    revokedSha256,
  });
  check(
    SCOPE.every(key => historical.record[key] === record[key]),
    'HISTORY_SCOPE_MISMATCH'
  );
  return historical;
}

function checkPredecessor(successor, predecessor) {
  check(
    successor.record.predecessorRecordSha256 === predecessor.target.doorRecordSha256,
    'PREDECESSOR_MISMATCH'
  );
}

function checkForward(bound, { history, expected, journal }, { count }) {
  if (bound.record.predecessorRecordSha256 === null) {
    check(
      HISTORY.every(key => history[key] === null),
      'FIRST_RELEASE_HISTORY_CONFLICT'
    );
  } else {
    const current = historyRecord(history.current, { record: bound.record, expected });
    checkPredecessor(bound, current);
    const { ledgerCount, ledgerSha256 } = current.record;
    check(
      count >= ledgerCount && ledgerDigest(journal.entries.slice(0, ledgerCount)) === ledgerSha256,
      'PREDECESSOR_LEDGER_MISMATCH'
    );
  }
}

function checkJournalPins(record, journal) {
  check(
    record.journalSha256 === journal.journalSha256 &&
      record.registrySha256 === journal.registrySha256,
    'MIGRATION_PINS_MISMATCH'
  );
  check(
    record.ledgerCount === journal.entries.length &&
      record.ledgerSha256 === ledgerDigest(journal.entries),
    'EXPECTED_LEDGER_MISMATCH'
  );
}

function qualifyContract(input, bound, ledger) {
  const { journal, manifest } = input;
  checkForward(bound, input, ledger);
  checkJournalPins(bound.record, journal);
  check(manifest?.sha256 === bound.envelope.manifestSha256, 'MANIFEST_MISMATCH');
  check(
    journal.contracts.includes(manifest.expandCount) &&
      ledger.count === manifest.expandCount &&
      ledger.sha256 === manifest.expandLedgerSha256,
    'EXPAND_PREFIX_MISMATCH'
  );
  return eligible('FORWARD_ELIGIBLE', bound);
}

function qualifyVerify(input, bound, ledger, phase) {
  checkJournalPins(bound.record, input.journal);
  check(ledger.count === bound.record.ledgerCount, 'VERIFY_LEDGER_INCOMPLETE');
  if (phase === null) {
    checkForward(bound, input, ledger);
    return eligible('VERIFY_ELIGIBLE', bound);
  }
  check(phase === 'contracted', 'ACTION_NOT_ALLOWED');
  return eligible('VERIFY_ELIGIBLE', bound);
}

function qualifyRestore(input, bound, ledger) {
  const { history, expected, journal, policy } = input;
  const context = { record: bound.record, expected };
  const current = historyRecord(history.current, context);
  const via = bound.envelope.viaDoorRecordSha256;
  const restoresCurrent = sameTarget(bound, current);
  if (via === null) {
    check(restoresCurrent, 'RESTORE_TARGET_MISMATCH');
    check(
      ledger.count === current.record.ledgerCount && ledger.sha256 === current.record.ledgerSha256,
      'REVERIFY_LEDGER_MISMATCH'
    );
    return { ...eligible('REVERIFY_ELIGIBLE', bound), viaDoorRecordSha256: via };
  }

  let successor;
  if (restoresCurrent) {
    successor = historyRecord(history.failedPromotion, context);
  } else {
    const predecessor = historyRecord(history.predecessor, context);
    check(sameTarget(bound, predecessor), 'RESTORE_TARGET_MISMATCH');
    check(history.failedPromotion === null, 'RESTORE_HISTORY_CONFLICT');
    successor = current;
  }
  check(via === successor.target.doorRecordSha256, 'VIA_MISMATCH');
  checkPredecessor(successor, bound);
  check(
    !restoresCurrent || ledger.count > current.record.ledgerCount,
    'FAILED_PROMOTION_LEDGER_UNCHANGED'
  );
  checkJournalPins(successor.record, journal);
  checkCompatibility(input.compatibilityBytes, {
    successor,
    predecessor: bound,
    journal,
    count: ledger.count,
    safeguards: policy.safeguards,
  });
  return { ...eligible('RESTORE_ELIGIBLE', bound), viaDoorRecordSha256: via };
}

// All trusted context is supplied by the caller. The result confers no authority to execute.
export function evaluateQualification(input) {
  try {
    const { material, expected, identity, entries, journal, observation, policy, history } = input;
    check(entries instanceof Map && entries.size <= MAX_JOURNAL_ENTRIES, 'DOOR_ENTRIES_INVALID');
    const folded = fold(entries);
    check(!folded.pending && folded.unresolved.length === 0, 'UNRESOLVED_PRIOR_OPERATION');
    const bound = bindRecord(material, expected);
    validateClaim(bound.envelope, { identity }, folded, entries);
    check(folded.state === 'fenced', 'ACTION_NOT_ALLOWED');
    check(
      observation?.fenceId === folded.fenceId && observation?.headSha256 === folded.headSha256,
      'OBSERVATION_STALE'
    );
    exact(history, HISTORY, 'HISTORY_REQUIRED');
    check(positive(policy?.validUntil) && policy.validUntil > expected.now, 'POLICY_UNAVAILABLE');
    checkSafeguards(policy.safeguards, observation.safeguards, bound.record.configSha256);
    validateMigrationJournal(journal);
    const ledger = checkObservedLedger(observation.ledger, journal);
    switch (bound.envelope.action) {
      case 'contract':
        return qualifyContract(input, bound, ledger);
      case 'verify':
        return qualifyVerify(input, bound, ledger, folded.phase);
      case 'restore':
        return qualifyRestore(input, bound, ledger);
      default:
        return { status: 'HOLD', code: 'ACTION_NOT_ALLOWED' };
    }
  } catch (error) {
    return { status: 'HOLD', code: codeOf(error) };
  }
}
