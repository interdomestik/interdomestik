import { LOCALES } from '@/i18n/locales';
import { actionFailure, defineAction } from '@/lib/safe-action';
import {
  saveNoFeeEvidenceCore as saveNoFeeEvidenceCommand,
  saveNoFeeEvidenceInputSchema,
  type SaveNoFeeEvidenceResult,
} from '@interdomestik/domain-claims/staff-claims/save-no-fee-evidence';
import { ROLES } from '@interdomestik/shared-auth';
import { revalidatePath } from 'next/cache';

type NoFeeEvidenceFailure = Extract<SaveNoFeeEvidenceResult, { ok: false }>['code'];

function noFeeEvidenceFailure(code: NoFeeEvidenceFailure) {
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

/** Staff record why an assigned case closes as resolved without a success fee (R-05 wrapper). */
export const saveNoFeeEvidenceCore = defineAction({
  name: 'staffClaims.saveNoFeeEvidence',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: saveNoFeeEvidenceInputSchema,
  subject: { type: 'claim', from: 'claimId' },
  async handler(input, { authority }) {
    const result = await saveNoFeeEvidenceCommand(authority, input);
    if (!result.ok) return noFeeEvidenceFailure(result.code);
    try {
      const claimId = input.claimId.trim();
      for (const locale of LOCALES) {
        revalidatePath(`/${locale}/staff/claims/${claimId}`);
      }
    } catch (error) {
      console.error('Staff claim refresh failed after commit', error);
    }
    return result.evidence;
  },
});
