import { AuditLogPage } from '@/features/admin/audit-log/components/AuditLogPage';
import { setRequestLocale } from 'next-intl/server';

export default async function AdminAuditLogRoute({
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
    <AuditLogPage
      locale={locale}
      search={{
        action: query.action,
        from: query.from,
        to: query.to,
        beforeCreatedAt: query.beforeCreatedAt,
        beforeId: query.beforeId,
      }}
    />
  );
}
