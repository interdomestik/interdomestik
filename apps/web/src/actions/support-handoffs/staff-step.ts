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
  expectedVersion: z.coerce.number().int().min(0),
});

/** The caller as the commands expect it: a session without a branch takes the stored one. */
export async function staffStepCaller({
  authority,
  requestHeaders,
  session,
}: ProtectedActionContext) {
  const withBranch = await resolveStaffSupportSessionBranch(session, authority);
  return { authority, requestHeaders, session: withBranch ?? session };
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
