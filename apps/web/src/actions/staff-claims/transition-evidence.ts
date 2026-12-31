'use server';

import { actionFailure, defineAction, markTargetRefused } from '@/lib/safe-action';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  invalidateVehicleTransitionEvidenceInput,
  recordVehicleTransitionEvidenceInput,
  writeVehicleTransitionEvidence,
} from '@interdomestik/domain-claims';
import { ROLES } from '@interdomestik/shared-auth';
import { revalidatePath } from 'next/cache';

async function applyVehicleTransitionEvidence(authority: TenantAuthority, input: unknown) {
  const result = await writeVehicleTransitionEvidence(authority, input);
  if (!result.success) {
    if (result.error === 'VEHICLE_EVIDENCE_REFUSED') {
      const failure = actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
      if (result.refusedDocumentId !== undefined) {
        return markTargetRefused(failure, { type: 'document', id: result.refusedDocumentId });
      }
      return result.caseAdmitted ? markTargetRefused(failure, { type: 'none' }) : failure;
    }
    return actionFailure('INTERNAL_SERVER_ERROR');
  }
  try {
    revalidatePath('/[locale]/staff/claims/[id]', 'page');
  } catch {
    console.error('Staff vehicle evidence refresh failed after commit');
  }
  return { evidenceId: result.data.evidenceId };
}

export const recordVehicleTransitionEvidence = defineAction({
  name: 'staffClaims.recordVehicleTransitionEvidence',
  basis: { kind: 'role', roles: [ROLES.staff] },
  subject: { type: 'claim', from: 'claimId' },
  input: recordVehicleTransitionEvidenceInput,
  handler: (input, { authority }) => applyVehicleTransitionEvidence(authority, input),
});

export const invalidateVehicleTransitionEvidence = defineAction({
  name: 'staffClaims.invalidateVehicleTransitionEvidence',
  basis: { kind: 'role', roles: [ROLES.staff, ROLES.admin, ROLES.tenant_admin] },
  subject: { type: 'claim', from: 'claimId' },
  input: invalidateVehicleTransitionEvidenceInput,
  handler: (input, { authority }) => applyVehicleTransitionEvidence(authority, input),
});
