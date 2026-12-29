import { AgentClientDetailV2Page } from '@/features/agent/clients/components/AgentClientDetailV2Page';
import { agentListLink, type AgentListQuery } from '@/features/agent/list-link';

export default async function AgentMemberDetailPage({
  params,
  searchParams,
}: {
  searchParams?: Promise<AgentListQuery>;
  params: Promise<{ locale: string; memberId: string }>;
}) {
  const { locale, memberId } = await params;
  return (
    <AgentClientDetailV2Page
      backHref={agentListLink('/agent/members', { q: (await searchParams)?.q })}
      id={memberId}
      locale={locale}
    />
  );
}
