import { canonical } from './strict-json.mjs';
import { allowed } from './fold.mjs';
import { MAX_JOURNAL_ENTRIES, MAX_UNRESOLVED, check } from './schema.mjs';

const RECOVERY_RESERVE = 3;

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
  check(folded.unresolved.length <= MAX_UNRESOLVED, 'TOO_MANY_UNRESOLVED');
  check(entries.size + 2 + missing <= MAX_JOURNAL_ENTRIES, 'JOURNAL_TOO_LARGE');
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
