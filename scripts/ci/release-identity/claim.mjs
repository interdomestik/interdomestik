import { canonical } from './strict-json.mjs';
import { readEntry } from './entry.mjs';
import { allowed } from './fold.mjs';
import { MAX_JOURNAL_ENTRIES, MAX_UNRESOLVED, check } from './schema.mjs';

const PAIR = 2; // one .begin and one .end
const ORDINARY_RESERVE = 1 + PAIR + PAIR; // abandoned .end, recovery, retry

// Count stored entries plus the conclusions still owed. Publishing any older .end moves one
// entry between those counts. A failed resolver adds at most a pair: its begin and either its
// stored end or the end now owed for it. A refusal attains that bound even at MAX_UNRESOLVED.
function checkCapacity({ generation, unresolved }, entries) {
  check(unresolved.length <= MAX_UNRESOLVED, 'TOO_MANY_UNRESOLVED');
  const missing = unresolved.filter(item => !entries.has(`${item.generation}.end`)).length;
  let reserve = ORDINARY_RESERVE;
  if (unresolved.length > 0) {
    // A committed resolver clears the set. If the latest begin named any generations and
    // work is still pending, this attempt spends its reservation, whether or not it joined
    // the set. Only a fence can have a nonempty resolves list in a folded journal.
    const name = `${generation}.begin`;
    const last = entries.get(name);
    const retry = last !== undefined && readEntry(name, last).entry.resolves.length > 0;
    reserve = retry ? 0 : PAIR;
  }
  check(entries.size + missing + PAIR + reserve <= MAX_JOURNAL_ENTRIES, 'JOURNAL_TOO_LARGE');
}

// The checks every action passes under the lock, against the fold, before it may claim a generation.
export function validateClaim(envelope, store, folded, entries) {
  const { identity } = store;
  check(
    envelope.storeId === identity.storeId &&
      envelope.door === identity.door &&
      envelope.environment === identity.environment,
    'STORE_IDENTITY_MISMATCH'
  );
  check(
    folded.storeId === null ||
      (folded.storeId === identity.storeId &&
        folded.door === identity.door &&
        folded.environment === identity.environment),
    'STORE_DIVERGED'
  );
  checkCapacity(folded, entries);
  check(envelope.generation === folded.generation + 1, 'STALE_GENERATION');
  check(envelope.priorHeadSha256 === folded.headSha256, 'STALE_HEAD');
  check(envelope.priorState === folded.state, 'PRIOR_STATE_MISMATCH');
  check(allowed(envelope.action, folded.state, folded.phase), 'ACTION_NOT_ALLOWED');
  check(
    envelope.action === 'fence' || folded.unresolved.length === 0,
    'UNRESOLVED_PRIOR_OPERATION'
  );
  if (envelope.action === 'verify' && folded.phase === 'contracted')
    check(canonical(envelope.target) === canonical(folded.contractedTarget), 'TARGET_MISMATCH');
  if (envelope.action === 'fence') {
    const byGeneration = list => [...list].sort((a, b) => a.generation - b.generation);
    check(
      canonical(byGeneration(envelope.resolves)) === canonical(byGeneration(folded.unresolved)),
      'RESOLVES_MISMATCH'
    );
    check(!folded.fenceIds.has(envelope.fenceId), 'FENCE_ID_REUSED');
  } else check(envelope.fenceId === folded.fenceId, 'FENCE_ID_MISMATCH');
}
