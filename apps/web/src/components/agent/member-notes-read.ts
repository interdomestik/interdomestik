/**
 * Whether a notes read failed (as opposed to being refused). Refusals (FORBIDDEN, a concealed
 * NOT_FOUND, UNAUTHORIZED, MISSING_TENANT, ...) stay a generic empty list, so no answer tells
 * whether the member or a note exists; only a server failure or rate limit shows a read error.
 */
export function isNotesReadFailure(result: Readonly<{ success: boolean; code?: string }>): boolean {
  return (
    !result.success && (result.code === 'INTERNAL_SERVER_ERROR' || result.code === 'RATE_LIMITED')
  );
}
