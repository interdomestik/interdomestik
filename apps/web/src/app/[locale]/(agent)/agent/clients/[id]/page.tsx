import { AgentClientDetailV2Page } from '@/features/agent/clients/components/AgentClientDetailV2Page';
import { agentListLink, type AgentListQuery } from '@/features/agent/list-link';

export default async function AgentMemberProfilePage({
  params,
  searchParams,
}: {
  searchParams?: Promise<AgentListQuery>;
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const { search, filter, from } = (await searchParams) ?? {};
  const backHref =
    from === 'home'
      ? '/agent#agent-preview-list'
      : agentListLink('/agent/clients', { search, filter });
  return <AgentClientDetailV2Page backHref={backHref} id={id} locale={locale} />;
}
