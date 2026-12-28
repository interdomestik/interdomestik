import type { Commission } from '@/actions/commissions';
import { formatClaimAmount } from '@/lib/utils/currency';
import { formatPilotDate } from '@/lib/utils/date';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { Clock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

export function CommissionsList({ commissions }: Readonly<{ commissions: Commission[] }>) {
  const t = useTranslations('agent.commissions');

  if (!commissions.length) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12">
          <Clock aria-hidden="true" className="mb-3 size-12 text-muted-foreground/30" />
          <p className="text-muted-foreground">{t('noCommissions')}</p>
          <p className="text-xs text-muted-foreground">{t('noCommissionsHint')}</p>
        </CardContent>
      </Card>
    );
  }

  const paid = commissions
    .filter(row => row.status === 'paid')
    .sort((left, right) => {
      if (!left.paidAt) return right.paidAt ? 1 : 0;
      if (!right.paidAt) return -1;
      return new Date(right.paidAt).getTime() - new Date(left.paidAt).getTime();
    });
  const other = commissions.filter(row => row.status !== 'paid');

  return (
    <>
      {!!paid.length && <CommissionRows title={t('paymentHistory')} rows={paid} />}
      {!!other.length && <CommissionRows title={t('recentCommissions')} rows={other} />}
    </>
  );
}

function CommissionRows({ title, rows }: Readonly<{ title: string; rows: Commission[] }>) {
  const t = useTranslations('agent.commissions');
  const locale = useLocale();

  return (
    <Card className="min-w-0 [overflow-wrap:anywhere]">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {rows.map(row => {
            const type = t(`types.${row.type}`);
            const date = formatPilotDate(
              row.status === 'paid' ? row.paidAt : row.earnedAt,
              locale,
              t('undated')
            );
            return (
              <li
                key={row.id}
                className="grid grid-cols-[minmax(0,1fr)_fit-content(50%)] items-start gap-x-2 py-3"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-2 gap-y-1">
                  <div className="min-w-0">
                    <p className="font-medium">{row.memberName || type}</p>
                    <p className="text-sm text-muted-foreground">
                      {row.memberName ? `${type} · ${date}` : date}
                    </p>
                  </div>
                  <Badge variant="secondary" className="min-w-0 max-w-full whitespace-normal">
                    {t(`status.${row.status}`)}
                  </Badge>
                </div>
                <span className="min-w-0 text-end font-semibold">
                  {formatClaimAmount(row.amount, row.currency, locale) ?? row.currency}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
