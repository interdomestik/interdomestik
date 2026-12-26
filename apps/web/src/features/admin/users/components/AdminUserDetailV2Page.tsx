import { OfficeMemberHistory } from '@/components/crm/office-member-history';
import { Link } from '@/i18n/routing';
import { membershipTone } from '@/components/office/membership-tone';
import { OFFICE_FORM } from '@/components/office/office-form';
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
  const statusTone = membershipTone(effectiveProfileStatus);

  const backHref = buildAdminUsersBackHref(searchParams ?? {});
  const backQuery = backHref.split('?')[1] ?? '';

  let effectiveSubscription = null;
  if (membership.source === 'sponsor' || membership.source === 'period') {
    effectiveSubscription = {
      planId: membership.source === 'sponsor' ? membership.planId : '',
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
    <div className="min-w-0 space-y-5">
      <div {...OFFICE_FORM}>
        <Link href={backHref} data-slot="page-head-back">
          <ArrowLeft aria-hidden="true" />
          {t('actions.back')}
        </Link>
        <UserProfileHeader
          locale={locale}
          member={{
            ...member,
            emailVerified: member.emailVerified ? new Date() : null,
          }}
          membershipStatus={effectiveProfileStatus}
          membershipTone={statusTone}
          isMembershipProfile={isMembershipProfile}
        />
      </div>

      <AdminUserRolesPanel userId={member.id} tenantId={tenantId} />

      <div
        {...OFFICE_FORM}
        className="grid min-w-0 items-start gap-5 [overflow-wrap:anywhere] min-[900px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      >
        <div className="min-w-0 space-y-5">
          {actorRole === 'admin' && (member.role === 'member' || member.role === 'user') ? (
            <OfficeMemberHistory member={{ id: member.id, fullName: member.name }} />
          ) : null}

          <ClaimsStatsCard locale={locale} counts={counts} />
          <RecentClaimsCard locale={locale} recentClaims={recentClaims} queryString={backQuery} />
        </div>
        <div className="min-w-0 space-y-5">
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
            membershipTone={statusTone}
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
      </div>
    </div>
  );
}
