import { getAgentUsers } from '@/actions/agent-users';
import { AgentUsersFilters } from '@/components/agent/agent-users-filters';
import { AgentUsersSections } from '@/components/agent/agent-users-sections';
import { canOpenAgentClientDetail } from '@/features/agent/clients/client-detail-access';
import { AgentRenewalsPage } from '@/features/agent/clients/components/agent-renewals-page';
import { getCachedSession } from '@/lib/auth.server';
import { getTranslations, setRequestLocale } from 'next-intl/server';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ search?: string; filter?: string | string[] }>;
};

export default async function AgentUsersPage({
  params,
  searchParams,
}: Readonly<Props>): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);

  const query = await searchParams;
  if (query.filter === 'renewals') {
    return AgentRenewalsPage({
      locale,
      search: typeof query.search === 'string' ? query.search : undefined,
      filters: <AgentUsersFilters autoFocus={false} />,
    });
  }
  const users = await getAgentUsers({ search: query.search });
  const session = await getCachedSession();
  const canOpenProfiles = canOpenAgentClientDetail(session?.user?.role);
  const t = await getTranslations({ locale, namespace: 'agent-members.members.page' });

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground">{t('description')}</p>
        </div>
      </div>

      <AgentUsersFilters />
      <AgentUsersSections users={users} canOpenProfiles={canOpenProfiles} />
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
