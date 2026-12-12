import { canonical } from './strict-json.mjs';
import { allowed } from './fold.mjs';
import { check } from './schema.mjs';

// The checks every action passes under the lock, against the fold, before it may claim a generation.
export function validateClaim(envelope, store, folded) {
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
  check(envelope.generation === folded.generation + 1, 'STALE_GENERATION');
  check(envelope.priorHeadSha256 === folded.headSha256, 'STALE_HEAD');
  check(envelope.priorState === folded.state, 'PRIOR_STATE_MISMATCH');
  check(allowed(envelope.action, folded.state, folded.phase), 'ACTION_NOT_ALLOWED');
  check(
    envelope.action === 'fence' || folded.unresolved.length === 0,
    'UNRESOLVED_PRIOR_OPERATION'
  );
  if (envelope.action === 'fence') {
    const byGeneration = list => [...list].sort((a, b) => a.generation - b.generation);
    check(
      canonical(byGeneration(envelope.resolves)) === canonical(byGeneration(folded.unresolved)),
      'RESOLVES_MISMATCH'
    );
    check(!folded.fenceIds.has(envelope.fenceId), 'FENCE_ID_REUSED');
  } else check(envelope.fenceId === folded.fenceId, 'FENCE_ID_MISMATCH');
}
