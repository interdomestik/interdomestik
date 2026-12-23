import type {
  StaffSupportHandoffErrorCode,
  SupportHandoffActionResult,
} from '@interdomestik/domain-claims/support-handoffs/types';
import { z } from 'zod';

import { actionFailure, type ActionFailure, type ProtectedActionContext } from '@/lib/safe-action';
import { resolveStaffSupportSessionBranch } from '@/lib/support-handoffs/staff-session';

/** The handoff and the version the staff member saw. Everything about the caller is the session's. */
export const staffStepInput = z.strictObject({
  handoffId: z.string().min(1),
  // Digits only: a blank version would be read as 0, the version of a handoff nobody has touched.
  expectedVersion: z.string().regex(/^\d{1,9}$/),
});

/** The step as the commands expect it. A session without a branch takes the stored one. */
export async function staffStep(
  { expectedVersion, handoffId }: z.output<typeof staffStepInput>,
  { authority, requestHeaders, session }: ProtectedActionContext
) {
  const withBranch = await resolveStaffSupportSessionBranch(session, authority);
  return {
    authority,
    expectedVersion: Number(expectedVersion),
    handoffId,
    requestHeaders,
    session: withBranch ?? session,
  };
}

// The command refuses a handoff of another tenant, branch or owner as a changed one, so CONFLICT
// never tells whether such a handoff exists.
const FAILURES: Readonly<Record<StaffSupportHandoffErrorCode, string>> = {
  OUT_OF_SCOPE: 'target_denied',
  STALE_VERSION: 'CONFLICT',
  UNAUTHORIZED: 'FORBIDDEN',
  UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  VALIDATION: 'VALIDATION_ERROR',
};

/** A success carries nothing: the command's row names the member and the tenant. */
export function staffStepOutcome(
  result: SupportHandoffActionResult<unknown, StaffSupportHandoffErrorCode>
): ActionFailure | undefined {
  if (result.success) return undefined;
  return actionFailure(result.code ? FAILURES[result.code] : 'INTERNAL_SERVER_ERROR');
}
