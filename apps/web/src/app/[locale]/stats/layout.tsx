import { PublicFrame } from '@/app/[locale]/components/public-frame';
import { setRequestLocale } from 'next-intl/server';

type Props = Readonly<{ children: React.ReactNode; params: Promise<{ locale: string }> }>;

export default async function PublicPageLayout({ children, params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <PublicFrame locale={locale}>{children}</PublicFrame>;
}
