import type { MemberPortalMembership } from '@interdomestik/domain-member';
import type { MembershipCard } from '@interdomestik/ui';
import type { ComponentProps } from 'react';

export type MembershipTone = ComponentProps<typeof MembershipCard>['tone'];

/** Green only while the membership runs without a reservation; the text always says the same. */
export function membershipTone({
  bucket,
  grantsNewCaseAccess,
}: MemberPortalMembership): MembershipTone {
  if (!grantsNewCaseAccess) return 'inactive';
  return bucket === 'active' || bucket === 'trialing' ? 'valid' : 'attention';
}
