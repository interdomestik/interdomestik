import type { getActionContext } from '@/actions/commissions/context';
import { getAgentLeaderboardCore } from '@/actions/leaderboard/get';
import { AgentVerifiedID } from '@/components/agent/agent-verified-id';
import { LeaderboardCard } from '@/components/agent/leaderboard-card';
import { PipelineChart } from '@/components/agent/pipeline-chart';
import { MatteAnchorCard } from '@/components/dashboard/matte-anchor-card';
import { Link } from '@/i18n/routing';
import { localizeSeededBranchName } from '@/lib/localize-seeded-branch-name';
import { Row, RowList } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';

import { readAgentDashboardBranch, readAgentDashboardV2Stats } from './agent-dashboard-v2-reads';
import { AgentHomeReadError } from './agent-home-parts';

export async function AgentHomeTools({
  session,
  authority,
  locale,
  isPro,
  isAgent,
}: Readonly<{
  session: NonNullable<Awaited<ReturnType<typeof getActionContext>>['session']>;
  authority: NonNullable<Awaited<ReturnType<typeof getActionContext>>['authority']>;
  locale: string;
  isPro: boolean;
  isAgent: boolean;
}>) {
  const agentId = session.user.id;
  const t = await getTranslations('agent');
  const tToolkit = await getTranslations('agent-toolkit');
  const [stats, branch, leaderboard] = await Promise.allSettled([
    isPro ? readAgentDashboardV2Stats({ agentId, authority }) : Promise.resolve(null),
    session.user.branchId
      ? readAgentDashboardBranch({ branchId: session.user.branchId, authority })
      : Promise.resolve(null),
    getAgentLeaderboardCore({ session, authority, period: 'month' }),
  ] as const);
  const readError =
    stats.status === 'rejected' || branch.status === 'rejected' || leaderboard.status === 'rejected'
      ? await AgentHomeReadError({ locale })
      : null;

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <MatteAnchorCard
          label={tToolkit('campaign.title')}
          description={t('dashboardV2.campaignDescription')}
          iconName="share"
          href="/agent/toolkit/campaign"
          compact
          testId="action-campaign"
        />
        <MatteAnchorCard
          label={tToolkit('guides.title')}
          description={t('dashboardV2.expertise')}
          iconName="globe"
          href="/agent/toolkit/guides"
          compact
          testId="action-guides"
        />
      </div>
      {!isAgent && (
        <RowList>
          <Row title={t('commissions.title')} href="/agent/commissions" linkAs={Link} />
        </RowList>
      )}
      {readError}
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {stats.status === 'fulfilled' && stats.value && (
            <>
              <p className="text-sm">
                {t('dashboardV2.active')}{' '}
                <span data-testid="agent-pulse-active">
                  {stats.value.newLeads + stats.value.contactedLeads}
                </span>
              </p>
              <PipelineChart data={stats.value} />
              <RowList>
                <Row title={t('crm')} href="/agent/crm" linkAs={Link} />
              </RowList>
            </>
          )}
          {leaderboard.status === 'fulfilled' && (
            <section id="agent-leaderboard">
              <LeaderboardCard initialResult={leaderboard.value} />
            </section>
          )}
        </div>
        <div className="min-w-0 lg:col-span-4">
          <section id="agent-verification">
            <AgentVerifiedID
              name={session.user.name ?? t('home.title')}
              agentId={agentId}
              createdAt={session.user.createdAt ?? new Date()}
              locale={locale}
              verifiedLabel={t('dashboardV2.verifiedAgent')}
              activeSinceLabel={t('dashboardV2.activeSince')}
            />
          </section>
        </div>
        <div className="min-w-0 lg:col-span-12">
          {branch.status === 'fulfilled' && branch.value && (
            <div id="agent-branch" className="flex flex-wrap items-baseline gap-2">
              <span className="text-sm font-medium text-muted-foreground">
                {t('dashboardV2.assignedBranch')}
              </span>
              <span className="text-sm font-semibold" data-testid="agent-branch-context">
                {localizeSeededBranchName(branch.value.name, locale)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
