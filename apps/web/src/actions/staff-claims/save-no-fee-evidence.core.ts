import { actionFailure } from '@/lib/safe-action';
import type { SaveNoFeeEvidenceResult } from '@interdomestik/domain-claims/staff-claims/save-no-fee-evidence';

type NoFeeEvidenceFailure = Extract<SaveNoFeeEvidenceResult, { ok: false }>['code'];

export function noFeeEvidenceFailure(code: NoFeeEvidenceFailure) {
  switch (code) {
    case 'not_found':
      // Recorded as a refusal, answered as NOT_FOUND: no oracle for claims outside the scope.
      return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
    case 'forbidden_role':
      return actionFailure('FORBIDDEN');
    case 'invalid_input':
      return actionFailure('VALIDATION_ERROR');
    default:
      return actionFailure('INTERNAL_SERVER_ERROR');
  }
}
