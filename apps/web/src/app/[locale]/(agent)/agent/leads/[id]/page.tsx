import { AgentLeadDetailV2Page } from '@/features/agent/leads/components/AgentLeadDetailV2Page';
import type { AppLocale } from '@/i18n/locales';

export default async function LeadDetailsPage({
  params,
  searchParams,
}: Readonly<{
  searchParams?: Promise<{ from?: string | string[] }>;
  params: Promise<{ locale: AppLocale; id: string }>;
}>) {
  const { locale, id } = await params;
  const from = (await searchParams)?.from;
  return <AgentLeadDetailV2Page id={id} locale={locale} from={from} />;
}
