import { CaseListState } from '@/components/office/case-list-state';
import filters from '@/components/office/claims-filters.module.css';
import { AGENT_OFFICE_FORM } from '@/components/office/office-form';
import { OpsTable } from '@/components/ops/OpsTable';
import { Button, PageHead } from '@interdomestik/ui';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { getAgentMembersPageData } from './_core';
import { AgentMembersSearch } from './components/agent-members-search';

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
    const href = memberSegment ? `/agent/members/${memberSegment}` : null;
    return {
      id: member.memberId,
      cells: [
        href ? (
          <div key="name" className="font-medium">
            <span className="min-[900px]:hidden">{member.name}</span>
            <Link
              href={href}
              data-testid="agent-member-link"
              className="hidden min-h-11 items-center underline-offset-4 hover:underline min-[900px]:inline-flex"
            >
              {member.name}
            </Link>
          </div>
        ) : (
          <span key="name" data-testid="agent-member-name" className="font-medium">
            {member.name}
          </span>
        ),
        member.memberNumber ?? '—',
      ],
      actions: (
        <div data-testid="agent-member-view-cell">
          {href ? (
            <Button asChild variant="outline" className="min-h-11">
              <Link
                href={href}
                data-testid="agent-member-view-link"
                aria-label={
                  member.memberNumber
                    ? t('members.list.viewMemberNumber', {
                        name: member.name,
                        number: member.memberNumber,
                      })
                    : t('members.list.viewMember', { name: member.name })
                }
              >
                {t('members.list.view')}
              </Link>
            </Button>
          ) : (
            '—'
          )}
        </div>
      ),
    };
  });

  return (
    <div {...AGENT_OFFICE_FORM} data-testid="agent-dashboard-page">
      <section className="space-y-3" data-testid="agent-members-ready">
        <PageHead
          title={t('members.cockpit.title')}
          description={t('members.cockpit.description')}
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
            <OpsTable
              rowLayout="amount-actions"
              columns={[
                { key: 'lead', header: t('members.table.headers.user') },
                { key: 'number', header: t('members.list.memberNumber') },
              ]}
              rows={rows}
              emptyLabel={t('members.panel.empty')}
              actionsHeader={t('members.list.view')}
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
