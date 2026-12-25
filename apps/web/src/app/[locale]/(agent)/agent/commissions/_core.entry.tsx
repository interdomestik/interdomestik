import { getActionContext } from '@/actions/commissions/context';
import { CommissionSummaryCard } from '@/components/agent/commission-summary-card';
import { CommissionsList } from '@/components/agent/commissions-list';
import { ReferralLinkCard } from '@/components/agent/referral-link-card';
import { OpsQueryState } from '@/components/ops/OpsQueryState';
import { getMyCommissionsCore } from '@interdomestik/domain-membership-billing/commissions/get-my';
import { getMyCommissionSummaryCore } from '@interdomestik/domain-membership-billing/commissions/summary';
import { getAgentReferralLinkCore } from '@interdomestik/domain-referrals/referrals/get-agent-link';
import { getTranslations } from 'next-intl/server';

export default async function AgentCommissionsPage({
  params,
}: Readonly<{
  params: Promise<{ locale: string }>;
}>): Promise<React.JSX.Element> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'agent.commissions' });
  const { session, authority } = await getActionContext();

  const [commissionsResult, summaryResult, referralLinkResult] = await Promise.all([
    getMyCommissionsCore({ session, authority }),
    getMyCommissionSummaryCore({ session, authority }),
    getAgentReferralLinkCore({ session, authority }),
  ]);

  const commissions = commissionsResult.success ? commissionsResult.data : undefined;
  const summary = summaryResult.success ? summaryResult.data : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-muted-foreground">{t('description')}</p>
      </div>

      <ReferralLinkCard referralLinkResult={referralLinkResult} />
      <OpsQueryState appearance="office" error={!summary} errorTitle={t('summaryReadFailed')}>
        {summary && <CommissionSummaryCard summary={summary} />}
      </OpsQueryState>
      <OpsQueryState appearance="office" error={!commissions} errorLabel={t('recentCommissions')}>
        {commissions && <CommissionsList commissions={commissions} />}
      </OpsQueryState>
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
