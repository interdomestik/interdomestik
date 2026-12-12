import { canonical } from './strict-json.mjs';
import { readEntry } from './entry.mjs';
import { allowed } from './fold.mjs';
import { MAX_JOURNAL_ENTRIES, MAX_UNRESOLVED, check } from './schema.mjs';

// An ordinary claim may leave one unresolved generation: its recovery adds three entries (begin,
// end, one abandoned `.end`) and must itself leave room for one retry of two entries.
const RECOVERY_RESERVE = 5;
const RETRY = 2;

// True when the latest generation is a resolver that named the maximum and was left unresolved
// (interrupted, or concluded without committing; the one resolver the fold does not track): the claim is then a retry of that same recovery.
function retriesLastResolver(entries, folded, envelope) {
  if (envelope.resolves.length < MAX_UNRESOLVED || folded.generation === 0) return false;
  const last = entries.get(`${folded.generation}.begin`);
  if (last === undefined) return false;
  try {
    const { entry } = readEntry(`${folded.generation}.begin`, last);
    return entry.action === 'fence' && entry.resolves.length >= MAX_UNRESOLVED;
  } catch {
    return false;
  }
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
  // Capacity is checked before anything is claimed, so a claim can never push the journal past the
  // reader's limits. A recovery fence adds its own begin and end plus one abandoned `.end` for each
  // named generation that has none yet: exactly the entries it will write. An ordinary claim also
  // leaves room for the recovery of the one generation it may leave unresolved.
  const recovery = envelope.action === 'fence' && envelope.resolves.length > 0;
  const missing = recovery
    ? envelope.resolves.filter(item => !entries.has(`${item.generation}.end`)).length
    : RECOVERY_RESERVE;
  // A recovery is admitted only if, should it fail or be interrupted, a retry still fits; a retry
  // of the unconcluded maximal resolver needs only its own entries (each attempt is admitted only
  // while it fits), so a recovery at the limit can always be resumed.
  const retry = recovery && retriesLastResolver(entries, folded, envelope);
  const reserve = recovery && !retry ? RETRY : 0;
  check(folded.unresolved.length <= MAX_UNRESOLVED, 'TOO_MANY_UNRESOLVED');
  check(entries.size + 2 + missing + reserve <= MAX_JOURNAL_ENTRIES, 'JOURNAL_TOO_LARGE');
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
