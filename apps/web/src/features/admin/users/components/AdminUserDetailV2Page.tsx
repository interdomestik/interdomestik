import { OfficeMemberHistory } from '@/components/crm/office-member-history';
import { Link } from '@/i18n/routing';
import { Button } from '@interdomestik/ui/components/button';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { ArrowLeft } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { AdminUserRolesPanel } from '@/app/[locale]/admin/users/[id]/_components/admin-user-roles-panel';
import { AgentInfoCard } from '@/app/[locale]/admin/users/[id]/_components/agent-info-card';
import { ClaimsStatsCard } from '@/app/[locale]/admin/users/[id]/_components/claims-stats-card';
import { MembershipInfoCard } from '@/app/[locale]/admin/users/[id]/_components/membership-info-card';
import { PreferencesCard } from '@/app/[locale]/admin/users/[id]/_components/preferences-card';
import { RecentClaimsCard } from '@/app/[locale]/admin/users/[id]/_components/recent-claims-card';
import { UserProfileHeader } from '@/app/[locale]/admin/users/[id]/_components/user-profile-header';
import { getAdminUserProfileCore } from '@/app/[locale]/admin/users/[id]/_core';
import { type AdminTenantOption } from '@/components/admin/admin-tenant-selector';

const RECENT_CLAIMS_LIMIT = 6;

const membershipStatusStyles: Record<string, string> = {
  active: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  active_in_grace: 'bg-amber-100 text-amber-700 border-amber-200',
  grace_expired: 'bg-rose-100 text-rose-700 border-rose-200',
  scheduled_cancel: 'bg-blue-100 text-blue-700 border-blue-200',
  trialing: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  canceled: 'bg-rose-100 text-rose-700 border-rose-200',
  none: 'bg-muted text-muted-foreground border-transparent',
  registered: 'bg-blue-100 text-blue-700 border-blue-200',
  operator: 'bg-sky-100 text-sky-700 border-sky-200',
};

type AdminUserDetailV2PageProps = Readonly<{
  id: string;
  locale: string;
  searchParams: Record<string, string | string[] | undefined>;
  authority: TenantAuthority | null;
  actorRole: string | null;
  actorBranchId: string | null;
  tenantClassificationOptions: AdminTenantOption[];
}>;

function getEffectiveProfileStatus({
  hasMemberNumber,
  hasSubscription,
  membershipStatus,
}: Readonly<{
  hasMemberNumber: boolean;
  hasSubscription: boolean;
  membershipStatus: string;
}>): string {
  if (!hasMemberNumber && !hasSubscription) {
    return 'operator';
  }

  if (!hasSubscription) {
    return 'registered';
  }

  return membershipStatus;
}

function buildAdminUsersBackHref(
  searchParams: Record<string, string | string[] | undefined>
): string {
  const backParams = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        backParams.append(key, item);
      }
      continue;
    }

    backParams.set(key, value);
  }

  const backQuery = backParams.toString();
  return backQuery ? `/admin/users?${backQuery}` : '/admin/users';
}

export async function AdminUserDetailV2Page({
  id,
  locale,
  searchParams,
  authority,
  actorRole,
  actorBranchId,
  tenantClassificationOptions,
}: AdminUserDetailV2PageProps): Promise<React.JSX.Element> {
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: 'admin.member_profile' });

  const result = await getAdminUserProfileCore({
    userId: id,
    authority,
    actor: { role: actorRole, branchId: actorBranchId },
    recentClaimsLimit: RECENT_CLAIMS_LIMIT,
  });
  if (result.kind === 'not_found') {
    return notFound();
  }

  const { member, subscription, preferences, counts, recentClaims, membershipStatus, membership } =
    result;
  // A found profile implies an authority; client components receive only its tenant id.
  const tenantId = authority ? readTenantAuthority(authority).tenantId : null;
  const hasMemberNumber = Boolean(member.memberNumber);
  const hasSubscription = Boolean(subscription) || membership.source !== 'none';
  const isMembershipProfile = hasMemberNumber || hasSubscription;
  const canReassignTenant = actorRole === 'super_admin' && tenantClassificationOptions.length > 0;
  const effectiveProfileStatus = getEffectiveProfileStatus({
    hasMemberNumber,
    hasSubscription,
    membershipStatus,
  });
  const membershipBadgeClass = membershipStatusStyles[effectiveProfileStatus];

  const backHref = buildAdminUsersBackHref(searchParams ?? {});
  const backQuery = backHref.split('?')[1] ?? '';

  let effectiveSubscription = null;
  if (membership.source === 'sponsor' || membership.source === 'period') {
    effectiveSubscription = {
      planId: membership.source === 'sponsor' ? membership.planId : 'none',
      currentPeriodStart: membership.windowStart,
      currentPeriodEnd: membership.windowEnd,
      ...membership.lifecycle,
    };
  } else if (membership.source === 'subscription') {
    effectiveSubscription = {
      planId: membership.subscription.planId ?? 'none',
      currentPeriodStart: membership.subscription.currentPeriodStart,
      currentPeriodEnd: membership.subscription.currentPeriodEnd,
      cancelAtPeriodEnd: membership.subscription.cancelAtPeriodEnd ?? false,
      gracePeriodEndsAt: membership.subscription.gracePeriodEndsAt,
    };
  }
  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Button asChild variant="ghost" size="sm">
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" />
            {t('actions.back')}
          </Link>
        </Button>
      </div>

      <UserProfileHeader
        locale={locale}
        member={{
          ...member,
          emailVerified: member.emailVerified ? new Date() : null,
        }}
        membershipStatus={effectiveProfileStatus}
        membershipBadgeClass={membershipBadgeClass}
        isMembershipProfile={isMembershipProfile}
      />

      <AdminUserRolesPanel userId={member.id} tenantId={tenantId} />

      {actorRole === 'admin' && (member.role === 'member' || member.role === 'user') ? (
        <OfficeMemberHistory member={{ id: member.id, fullName: member.name }} />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <MembershipInfoCard
          locale={locale}
          membershipSource={membership.source}
          coverageEnd={membership.source === 'sponsor' ? membership.coverageEnd : null}
          providerStatus={
            membership.source === 'sponsor' && subscription?.provider === 'paddle'
              ? subscription.status
              : null
          }
          subscription={effectiveSubscription}
          membershipStatus={effectiveProfileStatus}
          membershipBadgeClass={membershipBadgeClass}
          isMembershipProfile={isMembershipProfile}
          tenantClassificationPending={member.tenantClassificationPending === true}
          role={member.role}
          currentTenantId={tenantId}
          canReassignTenant={canReassignTenant}
          tenantOptions={tenantClassificationOptions}
          userId={member.id}
        />
        <AgentInfoCard locale={locale} agent={member.agent} />
        <PreferencesCard locale={locale} preferences={preferences ?? null} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ClaimsStatsCard locale={locale} counts={counts} />
        <RecentClaimsCard locale={locale} recentClaims={recentClaims} queryString={backQuery} />
      </div>
    </div>
  );
}
