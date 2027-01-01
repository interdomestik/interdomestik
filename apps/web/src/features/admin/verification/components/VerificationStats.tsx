import { formatMinorCurrency } from '@/lib/utils/currency';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { Info } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { CashVerificationRequestDTO } from '../server/types';

interface VerificationStatsProps {
  requests: readonly Pick<CashVerificationRequestDTO, 'amount' | 'currency'>[];
}

export function VerificationStats({ requests }: Readonly<VerificationStatsProps>) {
  const t = useTranslations('admin.leads');
  const locale = useLocale();
  // Amounts of two currencies are never added together.
  const totals = new Map<string, bigint>();
  for (const { amount, currency } of requests) {
    totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(amount));
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">{t('stats.count')}</CardTitle>
          <Info className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{requests.length}</div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">{t('stats.total_value')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold" data-testid="verification-total">
            {totals.size === 0 && 0}
            {[...totals].map(([currency, total]) => (
              <div key={currency}>{formatMinorCurrency(total, currency, locale)}</div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
