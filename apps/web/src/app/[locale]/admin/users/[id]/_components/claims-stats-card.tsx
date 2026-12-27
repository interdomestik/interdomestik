import { formatNumber } from '@/lib/utils/number';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
import { getTranslations } from 'next-intl/server';

export async function ClaimsStatsCard({
  locale,
  counts,
}: {
  locale: string;
  counts: { total: number; open: number; resolved: number; rejected: number };
}): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'admin.member_profile' });

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{t('sections.claims_overview')}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="divide-y">
          {(['total', 'open', 'resolved', 'rejected'] as const).map(key => (
            <div
              key={key}
              className="flex flex-wrap justify-between gap-2 py-2 first:pt-0 last:pb-0"
            >
              <dt>{t(`claims.${key}`)}</dt>
              <dd className="font-semibold tabular-nums">{formatNumber(counts[key], locale)}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
