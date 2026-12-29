import { FailedDeliveriesPage } from '@/features/admin/failed-deliveries/components/FailedDeliveriesPage';
import { setRequestLocale } from 'next-intl/server';

export default async function AdminFailedDeliveriesRoute({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  return (
    <FailedDeliveriesPage
      locale={locale}
      cursorInput={{
        status: query.status,
        createdAt: query.beforeCreatedAt,
        id: query.beforeId,
        rank: query.beforeRank,
        cursorStatus: query.beforeStatus,
      }}
    />
  );
}
