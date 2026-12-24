import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  getMembershipAccessBucket,
  getMembershipLifecycleBucket,
  membershipLifecycleGrantsAccess,
  type MembershipLifecycleBucket,
} from '@interdomestik/domain-membership-billing';
import { resolveEffectiveMembership } from '@interdomestik/domain-membership-billing/sponsor-coverage';

export type { MembershipLifecycleBucket } from '@interdomestik/domain-membership-billing';

export type MemberPortalMembership = {
  bucket: MembershipLifecycleBucket;
  /** With the end: the screen never names a last covered day before the cover began. */
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  grantsNewCaseAccess: boolean;
  coverageEnded?: true;
};

export async function getMemberPortalMembership(params: {
  authority: TenantAuthority;
  memberId: string;
  now?: Date;
}): Promise<MemberPortalMembership> {
  const { authority, memberId } = params;
  const { tenantId } = readTenantAuthority(authority);

  return withTenantAuthority(authority, async tx => {
    const now = params.now ?? new Date();
    const memberships = await resolveEffectiveMembership(tx, tenantId, [memberId], now);
    const membership = memberships.get(memberId);
    const subscription = membership?.source === 'subscription' ? membership.subscription : null;
    const window =
      membership?.source === 'sponsor' || membership?.source === 'period' ? membership : null;
    const lifecycle = { subscription: window?.lifecycle ?? subscription, now };
    const bucket = getMembershipLifecycleBucket(lifecycle);
    const accessBucket = getMembershipAccessBucket(lifecycle);

    return {
      bucket,
      currentPeriodStart: window?.windowStart ?? subscription?.currentPeriodStart ?? null,
      currentPeriodEnd: window?.windowEnd ?? subscription?.currentPeriodEnd ?? null,
      grantsNewCaseAccess: membershipLifecycleGrantsAccess(accessBucket),
      ...(bucket !== accessBucket ? { coverageEnded: true as const } : {}),
    };
  });
}
