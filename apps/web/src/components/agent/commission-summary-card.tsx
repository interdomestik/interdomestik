import { formatClaimAmount } from '@/lib/utils/currency';
import type { AgentCommissionCurrencySummary } from '@/actions/commissions';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';

export function CommissionSummaryCard({
  summary,
}: Readonly<{ summary: AgentCommissionCurrencySummary[] }>) {
  const t = useTranslations('agent.commissions');
  const locale = useLocale();
  if (!summary.length) return null;

  return (
    <section className="space-y-3" aria-label={t('summary')} data-testid="agent-commission-summary">
      {summary.map(({ currency, totalApproved, totalPaid, totalPending }) => {
        const formatAmount = (amount: number) =>
          formatClaimAmount(amount.toFixed(2), currency, locale) ?? currency;
        const amounts = [
          { label: 'paid', value: totalPaid, color: 'bg-primary' },
          { label: 'approved', value: totalApproved, color: 'bg-primary/60' },
          { label: 'pending', value: totalPending, color: 'bg-primary/30' },
        ] as const;
        return (
          <Card key={currency} className="min-w-0 [overflow-wrap:anywhere]">
            <CardHeader>
              <CardTitle>
                {t('title')} · {currency}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <dl>
                <dt className="text-muted-foreground">{t('earned')}</dt>
                <dd className="text-2xl font-bold">{formatAmount(totalPaid + totalApproved)}</dd>
              </dl>
              {amounts.every(({ value }) => value >= 0) &&
                amounts.some(({ value }) => value > 0) && (
                  <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full">
                    {amounts.map(({ label, value, color }) => (
                      <div key={label} className={color} style={{ flexGrow: value }} />
                    ))}
                  </div>
                )}
              <dl className="grid gap-3 sm:grid-cols-3">
                {amounts.map(({ label, value, color }) => (
                  <div key={label}>
                    <dt className="flex items-start gap-2 text-sm text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 size-2.5 shrink-0 rounded-full ${color}`}
                      />
                      <span>{t(label)}</span>
                    </dt>
                    <dd className="font-semibold">{formatAmount(value)}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
