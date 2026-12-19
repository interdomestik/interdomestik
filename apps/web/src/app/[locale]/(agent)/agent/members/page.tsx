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

  return (
    <div data-testid="agent-dashboard-page">
      <section className="space-y-4" data-testid="agent-members-ready">
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <div>
            <h1 className="text-2xl font-bold">{t('members.cockpit.title')}</h1>
            <p className="text-muted-foreground">{t('members.cockpit.description')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2" data-testid="agent-primary-actions">
            <Link
              href="/agent/members"
              className="inline-flex items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
              data-testid="agent-members-cta"
            >
              {t('members.cockpit.my_members_cta')}
            </Link>
          </div>

          <Link
            href="/agent/crm"
            className="inline-flex w-fit items-center text-sm font-medium underline-offset-4 hover:underline"
            data-testid="agent-support-link"
          >
            {t('members.cockpit.support_link')}
          </Link>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <AgentMembersSearch initialQuery={search ?? ''} />
        </div>

        {members.length === 0 && search ? (
          <div data-testid="agent-members-no-results">{t('members.list.noResults')}</div>
        ) : null}

        {members.length === 0 && !search ? (
          <div data-testid="agent-members-empty">{t('members.panel.empty')}</div>
        ) : null}

        {members.length > 0 ? (
          <div data-testid="agent-members-list" className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-2">{t('members.table.headers.user')}</th>
                  <th className="py-2">{t('members.list.memberNumber')}</th>
                  <th className="py-2">{t('members.list.view')}</th>
                </tr>
              </thead>
              <tbody>
                {members.map(member => {
                  const memberSegment = toLinkPathSegment(member.memberId);
                  const detailHref = memberSegment ? `/agent/members/${memberSegment}` : null;
                  return (
                    <tr key={member.memberId} data-testid="agent-member-row" className="border-t">
                      <td className="py-3">
                        {detailHref ? (
                          <Link
                            href={detailHref}
                            data-testid="agent-member-link"
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {member.name}
                          </Link>
                        ) : (
                          <span data-testid="agent-member-name" className="font-medium">
                            {member.name}
                          </span>
                        )}
                      </td>
                      <td className="py-3">{member.memberNumber ?? '—'}</td>
                      <td className="py-3" data-testid="agent-member-view-cell">
                        {detailHref ? (
                          <Link
                            href={detailHref}
                            data-testid="agent-member-view-link"
                            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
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
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
