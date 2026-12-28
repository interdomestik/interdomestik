import { CaseListState } from '@/components/office/case-list-state';
import filters from '@/components/office/claims-filters.module.css';
import { AGENT_OFFICE_FORM } from '@/components/office/office-form';
import { OfficeTable } from '@/components/office/office-table';
import { ChevronRight } from 'lucide-react';
import { Button, PageHead } from '@interdomestik/ui';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { agentListLink } from '@/features/agent/list-link';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { getAgentMembersPageData } from './_core';
import { AgentMembersSearch } from './components/agent-members-search';

export async function generateMetadata({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'nav.office' });
  return { title: t('members') };
}

export default async function AgentMembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<{ q?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'agent-members' });
  const authorized = await authorizeSessionTenant(await headers());

  if (!authorized) {
    redirect(`/${locale}/login`);
  }

  const { session, authority } = authorized;
  if (session.user.role !== 'agent') {
    notFound();
  }

  const resolvedSearchParams = await searchParams;
  const { members, search } = await getAgentMembersPageData({
    searchParams: resolvedSearchParams,
    authority,
  });

  const rows = members.map(member => {
    const memberSegment = toLinkPathSegment(member.memberId);
    const href = memberSegment
      ? agentListLink(`/agent/members/${memberSegment}`, { q: search })
      : null;
    return {
      key: member.memberId,
      cells: {
        name: href ? (
          <Link
            href={href}
            data-testid="agent-member-link"
            data-office-row-link=""
            className="flex min-h-11 min-w-0 items-center justify-between gap-2 font-semibold"
          >
            <span>{member.name}</span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-primary" />
          </Link>
        ) : (
          <span data-testid="agent-member-name" className="font-semibold">
            {member.name}
          </span>
        ),
        number: member.memberNumber ?? '—',
      },
    };
  });

  return (
    <div {...AGENT_OFFICE_FORM} data-testid="agent-dashboard-page">
      <section className="space-y-3" data-testid="agent-members-ready">
        <PageHead
          title={t('members.cockpit.title')}
          description={t('members.cockpit.description')}
          className="max-[899.9px]:[&>p]:hidden"
          action={
            <div data-testid="agent-primary-actions">
              <Button asChild>
                <Link href="/agent/members" data-testid="agent-members-cta">
                  {t('members.cockpit.my_members_cta')}
                </Link>
              </Button>
            </div>
          }
        />
        <Button asChild variant="ghost" className="min-h-11 whitespace-normal">
          <Link href="/agent/crm" data-testid="agent-support-link">
            {t('members.cockpit.support_link')}
          </Link>
        </Button>
        <div data-slot="filter-bar" className={`${filters.bar} ${filters.joined}`}>
          <AgentMembersSearch initialQuery={search ?? ''} />
        </div>
        {rows.length ? (
          <div data-testid="agent-members-list">
            <OfficeTable
              caption={t('members.cockpit.my_members_cta')}
              columns={[
                { key: 'name', label: t('members.table.headers.user') },
                { key: 'number', label: t('members.list.memberNumber'), desktopOnly: true },
              ]}
              rows={rows}
              rowTestId="agent-member-row"
            />
          </div>
        ) : (
          <CaseListState
            kind="empty"
            title={search ? t('members.list.noResults') : t('members.panel.empty')}
            testId={search ? 'agent-members-no-results' : 'agent-members-empty'}
          />
        )}
      </section>
    </div>
  );
}
