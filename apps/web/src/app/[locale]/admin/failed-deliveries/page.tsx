import { FailedDeliveriesPage } from '@/features/admin/failed-deliveries/components/FailedDeliveriesPage';
import { setRequestLocale } from 'next-intl/server';

export default async function AdminFailedDeliveriesRoute({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);
  return <FailedDeliveriesPage locale={locale} />;
}
