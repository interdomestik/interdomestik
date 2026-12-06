import { getActionContext } from '@/actions/commissions/context';
import { getAgentLeaderboardCore } from '@/actions/leaderboard/get';
import { AgentVerifiedID } from '@/components/agent/agent-verified-id';
import { LeaderboardCard } from '@/components/agent/leaderboard-card';
import { PipelineChart } from '@/components/agent/pipeline-chart';
import { ReferralLinkCard } from '@/components/agent/referral-link-card';
import { MatteAnchorCard } from '@/components/dashboard/matte-anchor-card';
import { Link } from '@/i18n/routing';
import { localizeSeededBranchName } from '@/lib/localize-seeded-branch-name';
import { formatEuro } from '@/lib/utils/currency';
import { formatPilotLongDate } from '@/lib/utils/date';
import { getMyCommissionSummaryCore } from '@interdomestik/domain-membership-billing/commissions/summary';
import { getAgentReferralLinkCore } from '@interdomestik/domain-referrals/referrals/get-agent-link';
import { ensureTenantId } from '@interdomestik/shared-auth';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@interdomestik/ui';
import { ArrowRight, UserPlus } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { readAgentDashboardBranch, readAgentDashboardV2Stats } from './agent-dashboard-v2-reads';

export async function AgentDashboardV2Page({
  locale,
  tier = 'standard',
}: {
  locale: string;
  tier?: string;
}) {
  setRequestLocale(locale);

  const t = await getTranslations('agent');
  const tToolkit = await getTranslations('agent-toolkit');
  const { session, authority } = await getActionContext();

  if (!session?.user || !authority) {
    redirect('/auth/login');
  }

  const agentId = session.user.id;
  // Fails closed for a session without a tenant; the reads take their tenant from the authority.
  ensureTenantId(session);

  const [stats, branch, referralLinkResult, leaderboardResult, summaryResult] = await Promise.all([
    readAgentDashboardV2Stats({ agentId, authority }),
    session.user.branchId
      ? readAgentDashboardBranch({ branchId: session.user.branchId, authority })
      : null,
    getAgentReferralLinkCore({ session, authority }),
    getAgentLeaderboardCore({ session, authority, period: 'month' }),
    getMyCommissionSummaryCore({ session, authority }),
  ]);

  const summary = summaryResult.success ? summaryResult.data : null;

  const isPro = ['pro', 'office'].includes(tier);

  return (
    <div className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
      <div className="flex min-w-0 flex-col items-start gap-4 border-b border-border pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground">
            {t('dashboard')} — {formatPilotLongDate(new Date(), locale)}
          </p>
          {branch && (
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-sm font-medium text-muted-foreground">
                {t('dashboardV2.assignedBranch')}:
              </span>
              <span className="text-sm font-semibold" data-testid="agent-branch-context">
                {localizeSeededBranchName(branch.name, locale)}
              </span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild>
            {isPro ? (
              <Link href="/agent/leads">
                {t('dashboardV2.addNewLead')} <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            ) : (
              <Link href="/agent/pos">
                {t('dashboardV2.rapidPosSale')} <UserPlus className="ml-2 h-4 w-4" />
              </Link>
            )}
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/member" data-testid="agent-member-dashboard-cta">
              {t('dashboardV2.myMemberDashboard')}
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid min-w-0 items-stretch gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 items-center justify-center lg:justify-start">
          <AgentVerifiedID
            name={session.user.name ?? 'Agent'}
            agentId={agentId}
            createdAt={session.user.createdAt ?? new Date()}
            locale={locale}
            verifiedLabel={t('dashboardV2.verifiedAgent')}
            activeSinceLabel={t('dashboardV2.activeSince')}
          />
        </div>

        <Card className="min-w-0 bg-muted/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">{t('dashboardV2.monthlyPace')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="text-3xl font-semibold tabular-nums">
              {summary ? formatEuro((summary.totalPaid ?? 0) / 100, locale, 0) : '—'}
            </div>
            <p className="text-sm text-muted-foreground">{t('dashboardV2.paidThisMonth')}</p>
          </CardContent>
          <div className="absolute bottom-0 left-0 w-full h-1 bg-white/5 overflow-hidden">
            <div className="h-full w-1/3 bg-indigo-500/50 shadow-[0_0_10px_rgba(99,102,241,0.5)] animate-shimmer" />
          </div>
        </Card>

        <Card className="min-w-0 bg-muted/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">
              {isPro ? t('dashboardV2.pipelinePulse') : t('dashboardV2.clientBase')}
            </CardTitle>
          </CardHeader>
          <CardContent className={isPro ? 'grid grid-cols-3 gap-3' : 'flex flex-col items-start'}>
            {isPro ? (
              <>
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span
                    className="text-xl font-semibold tabular-nums"
                    data-testid="agent-pulse-active"
                  >
                    {stats.newLeads + stats.contactedLeads}
                  </span>
                  <span className="text-xs text-muted-foreground">{t('dashboardV2.active')}</span>
                </div>
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span
                    className="text-xl font-semibold tabular-nums"
                    data-testid="agent-pulse-won"
                  >
                    {stats.wonDeals}
                  </span>
                  <span className="text-xs text-muted-foreground">{t('dashboardV2.won')}</span>
                </div>
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span className="text-xl font-semibold tabular-nums" data-testid="agent-pulse-cr">
                    {(() => {
                      const total = stats.newLeads + stats.contactedLeads + stats.wonDeals;
                      if (total === 0) return '0%';
                      return `${Math.round((stats.wonDeals / total) * 100)}%`;
                    })()}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t('dashboardV2.conversion')}
                  </span>
                </div>
              </>
            ) : (
              <div className="space-y-1">
                <span
                  className="text-3xl font-semibold tabular-nums"
                  data-testid="agent-total-clients"
                >
                  {stats.clientCount}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('dashboardV2.totalClients')}
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <MatteAnchorCard
          label={tToolkit('campaign.title')}
          description={t('dashboardV2.campaignDescription')}
          iconName="share"
          href="/agent/toolkit/campaign"
          compact
          testId="action-campaign"
        />
        <MatteAnchorCard
          label={isPro ? t('dashboardV2.rapidProspect') : t('dashboardV2.rapidPosLabel')}
          description={isPro ? t('dashboardV2.addLead') : t('dashboardV2.quickSale')}
          iconName="user-plus"
          href={isPro ? '/agent/leads' : '/agent/pos'}
          compact
          testId="action-prospect"
        />
        <MatteAnchorCard
          label={t('dashboardV2.earningsBoost')}
          description={t('commissions.title')}
          iconName="trending-up"
          href="/agent/commissions"
          compact
          testId="action-commissions"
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

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8 space-y-6">
          {isPro && <PipelineChart data={stats} />}
          <LeaderboardCard initialResult={leaderboardResult} />
        </div>

        <div className="min-w-0 lg:col-span-4 space-y-6">
          <ReferralLinkCard referralLinkResult={referralLinkResult} />
          <Card className="bg-muted/30">
            <CardHeader>
              <CardTitle>{t('commissions.summary')}</CardTitle>
              <CardDescription>{t('dashboardV2.existingDataPreserved')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex justify-between items-center" data-testid="commission-pending">
                <span className="text-sm text-muted-foreground">{t('commissions.pending')}</span>
                <span className="font-semibold">
                  {formatEuro((summary?.totalPending ?? 0) / 100, locale)}
                </span>
              </div>
              <div className="flex justify-between items-center" data-testid="commission-approved">
                <span className="text-sm text-muted-foreground">{t('commissions.approved')}</span>
                <span className="font-semibold text-green-600">
                  {formatEuro((summary?.totalApproved ?? 0) / 100, locale)}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 lg:col-span-12">
          <Card>
            <CardHeader>
              <CardTitle>{t('dashboardV2.yourClients')}</CardTitle>
              <CardDescription>
                {t('dashboardV2.clientsSignedUp', { count: stats.clientCount })}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8 text-muted-foreground">
                {stats.clientCount === 0 ? (
                  <div>
                    <p className="mb-4">{t('dashboardV2.noClientsYet')}</p>
                    <Button asChild>
                      {isPro ? (
                        <Link href="/agent/leads">{t('dashboardV2.addYourFirstLead')}</Link>
                      ) : (
                        <Link href="/agent/pos">{t('dashboardV2.startRapidPosSale')}</Link>
                      )}
                    </Button>
                  </div>
                ) : (
                  <Button asChild variant="outline">
                    <Link href="/agent/clients">{t('dashboardV2.viewAllClients')}</Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
