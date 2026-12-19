import { MemberImportPage } from '@/features/admin/member-import/components/MemberImportPage';
import { setRequestLocale } from 'next-intl/server';

export default async function AdminMemberImportRoute({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);
  return <MemberImportPage locale={locale} />;
}
