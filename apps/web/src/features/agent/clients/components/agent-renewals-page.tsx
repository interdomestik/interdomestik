import 'server-only';

import { getAgentRenewals } from '@/actions/agent-users/get';
import { agentListLink } from '@/features/agent/list-link';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { PageHead, Row, RowList } from '@interdomestik/ui';
import { ArrowLeft } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { canOpenAgentClientDetail } from '../client-detail-access';

export async function AgentRenewalsPage({
  locale,
  search,
  filters,
}: Readonly<{
  locale: string;
  search?: string;
  filters: ReactNode;
}>) {
  const authorized = await authorizeSessionTenant();
  if (
    !authorized ||
    !canOpenAgentClientDetail(authorized.session.user.role) ||
    !authorized.session.user.branchId?.trim()
  ) {
    notFound();
  }

  const t = await getTranslations({ locale, namespace: 'agent.renewals' });
  const tHome = await getTranslations({ locale, namespace: 'agent.home' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });
  const result = await getAgentRenewals({ ...authorized, search }).then(
    clients => ({ status: 'loaded', clients }) as const,
    () => ({ status: 'failed' }) as const
  );
  const clients = result.status === 'loaded' ? result.clients : null;

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]" data-testid="agent-renewals-view">
      <Link
        href="/agent"
        data-slot="page-head-back"
        className="inline-flex min-h-11 min-w-11 items-center gap-2 font-semibold text-primary hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        {tCommon('back')}
      </Link>
      <PageHead title={tHome('renewals')} />
      {filters}
      <section className="min-w-0 rounded-panel border bg-card p-4">
        {clients === null && <p role="alert">{t('readFailed')}</p>}
        {clients?.length === 0 && <p>{t('empty')}</p>}
        {!!clients?.length && (
          <RowList className="list-[''] divide-y" data-testid="agent-renewal-list">
            {clients.map(client => {
              const segment = toLinkPathSegment(client.id, ['new']);
              return (
                <Row
                  key={client.id}
                  title={client.name || client.email}
                  detail={
                    <>
                      {client.name && <span className="block">{client.email}</span>}
                      <span className="mt-1 block">
                        <span className="inline-block max-w-full rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning-soft-foreground">
                          {t('lastDay', {
                            date: formatLastCoveredDay(client.end, locale, '-', client.start),
                          })}
                        </span>
                      </span>
                    </>
                  }
                  href={
                    segment
                      ? agentListLink(`/agent/clients/${segment}`, { search, filter: 'renewals' })
                      : undefined
                  }
                  linkAs={Link}
                  className="flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-md py-2 hover:bg-muted/50 [&_[data-slot=row-arrow]]:size-4 [&_[data-slot=row-arrow]]:shrink-0 [&_[data-slot=row-arrow]]:text-primary [&_[data-slot=row-detail]]:block [&_[data-slot=row-detail]]:text-sm [&_[data-slot=row-detail]]:text-muted-foreground [&_[data-slot=row-text]]:min-w-0 [&_[data-slot=row-text]]:flex-1 [&_[data-slot=row-title]]:block [&_[data-slot=row-title]]:font-semibold"
                />
              );
            })}
          </RowList>
        )}
      </section>
    </div>
  );
}
