import { ActivityFeed } from '@/components/crm/activity-feed';
import { LogActivityDialog } from '@/components/crm/log-activity-dialog';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { MissingTenantError } from '@interdomestik/shared-auth';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { canOpenAgentClientDetail } from '@/features/agent/clients/client-detail-access';
import { getAgentClientProfileCore } from '@/app/[locale]/(agent)/agent/clients/[id]/_core';
import { AgentCard } from '@/app/[locale]/(agent)/agent/clients/[id]/components/agent-card';
import { MemberHeader } from '@/app/[locale]/(agent)/agent/clients/[id]/components/member-header';
import { MembershipCard } from '@/app/[locale]/(agent)/agent/clients/[id]/components/membership-card';
import { PreferencesCard } from '@/app/[locale]/(agent)/agent/clients/[id]/components/preferences-card';

export async function AgentClientDetailV2Page({
  backHref = '/agent/clients',
  id,
  locale,
}: {
  backHref?: '/agent/members' | '/agent/clients';
  id: string;
  locale: string;
}): Promise<React.JSX.Element> {
  setRequestLocale(locale);

  let authorized: Awaited<ReturnType<typeof authorizeSessionTenant>>;
  try {
    authorized = await authorizeSessionTenant(await headers());
  } catch (error) {
    // A session without a tenant cannot view client profiles.
    if (error instanceof MissingTenantError) return notFound();
    throw error;
  }
  if (!authorized) {
    return notFound();
  }
  const { session, authority } = authorized;

  const role = (session.user as { role?: string | null }).role;
  if (!canOpenAgentClientDetail(role)) {
    return notFound();
  }

  // Auth widening relies on tenantId as input to domain-agent assignment checks.
  if (!session.user.tenantId) {
    return notFound();
  }

  const t = await getTranslations({ locale, namespace: 'agent-members.members.profile' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });
  const tAgent = await getTranslations({ locale, namespace: 'agent' });

  const result = await getAgentClientProfileCore({
    memberId: id,
    viewer: { id: session.user.id, role },
    authority,
  });

  if (result.kind !== 'ok') {
    return notFound();
  }

  const { member, membership, preferences, activities } = result;

  const translationProps = { t, tCommon, locale };

  return (
    <section
      data-testid="agent-member-detail-ready"
      className="min-w-0 space-y-8 [overflow-wrap:anywhere]"
    >
      <MemberHeader
        backHref={backHref}
        member={member}
        membership={membership}
        {...translationProps}
      />

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3">
        <MembershipCard membership={membership} {...translationProps} />
        <AgentCard member={member} {...translationProps} />
        <PreferencesCard preferences={preferences} {...translationProps} />
      </div>

      {/* Member Activities Section */}
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-3">
          <CardHeader className="flex flex-col items-start gap-3 space-y-0 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <CardTitle className="min-w-0">{tAgent('activity.section_title')}</CardTitle>
            <LogActivityDialog entityId={member.id} entityType="member" />
          </CardHeader>
          <CardContent>
            <ActivityFeed activities={activities} />
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
