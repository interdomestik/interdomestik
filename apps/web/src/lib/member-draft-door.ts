import { evaluateNeutralOtpHost } from '@/app/api/auth/[...all]/neutral-otp-boundary';
import { resolveDefaultPublicTenantId } from '@/lib/tenant/tenant-hosts';
import type { MemberPortalMembership } from '@interdomestik/domain-member';

/**
 * The pre-membership draft door (IDA-DG23, T117B): a member or user of the door's home tenant on
 * the door may keep Free Start drafts without membership. Unknown or malformed input means no.
 */
export function isDraftDoorMember(
  headers: Headers,
  role: string | null | undefined,
  accessTenantId: string | null | undefined
): boolean {
  try {
    return (
      evaluateNeutralOtpHost(headers) &&
      (role === 'member' || role === 'user') &&
      Boolean(accessTenantId) &&
      accessTenantId === resolveDefaultPublicTenantId()
    );
  } catch {
    return false;
  }
}

/**
 * Whether the member's primary "new case" action stays the draft-only intake. It does only before
 * any membership: a member whose membership lapsed (canceled, grace expired, coverage ended) is led
 * to their membership. With one door every member reaches this host, so the door alone can no
 * longer stand for "pre-membership" as the former tenant hosts let it (lead decision, 2026-12-19).
 * Saved drafts stay reachable at `?mode=drafts`; only the primary action changes.
 */
export function keepsPreMembershipDraftEntry(
  membership: Pick<MemberPortalMembership, 'bucket' | 'coverageEnded'>
): boolean {
  return membership.bucket === 'none' && membership.coverageEnded !== true;
}
