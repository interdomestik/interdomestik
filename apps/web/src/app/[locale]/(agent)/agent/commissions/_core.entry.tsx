import { getActionContext } from '@/actions/commissions/context';
import { CommissionSummaryCard } from '@/components/agent/commission-summary-card';
import { CommissionsList } from '@/components/agent/commissions-list';
import { ReferralLinkCard } from '@/components/agent/referral-link-card';
import { OpsQueryState } from '@/components/ops/OpsQueryState';
import { Link } from '@/i18n/routing';
import { getMyCommissionsCore } from '@interdomestik/domain-membership-billing/commissions/get-my';
import { getMyCommissionSummaryCore } from '@interdomestik/domain-membership-billing/commissions/summary';
import { getAgentReferralLinkCore } from '@interdomestik/domain-referrals/referrals/get-agent-link';
import { getTranslations } from 'next-intl/server';

export default async function AgentCommissionsPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams?: Promise<{ view?: string | string[] }>;
}>): Promise<React.JSX.Element> {
  const { locale } = await params;
  // The new home link is read-only. The legacy referral view can issue a code on demand.
  const amountsOnly = (await searchParams)?.view === 'amounts';
  const t = await getTranslations({ locale, namespace: 'agent.commissions' });
  const { session, authority } = await getActionContext();

  const [commissionsResult, summaryResult, referralLinkResult] = await Promise.all([
    getMyCommissionsCore({ session, authority }),
    getMyCommissionSummaryCore({ session, authority }),
    amountsOnly ? null : getAgentReferralLinkCore({ session, authority }),
  ]);

  const commissions = commissionsResult.success ? commissionsResult.data : undefined;
  const summary = summaryResult.success ? summaryResult.data : undefined;

  return (
    <div className="min-w-0 space-y-4" data-testid="agent-commissions-view">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
      </div>

      <OpsQueryState appearance="office" error={!summary} errorTitle={t('summaryReadFailed')}>
        {summary && <CommissionSummaryCard summary={summary} />}
      </OpsQueryState>
      <OpsQueryState appearance="office" error={!commissions} errorLabel={t('recentCommissions')}>
        {commissions && <CommissionsList commissions={commissions} />}
      </OpsQueryState>
      {referralLinkResult ? (
        <ReferralLinkCard referralLinkResult={referralLinkResult} />
      ) : (
        <Link
          className="inline-flex min-h-11 min-w-11 items-center underline"
          href="/agent/commissions"
          prefetch={false}
        >
          {t('referralLink.title')}
        </Link>
      )}
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
