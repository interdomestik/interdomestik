import 'server-only';

import { getAgentRenewals } from '@/actions/agent-users/get';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { Button, PageHead, Row, RowList, Status } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { canOpenAgentClientDetail } from '../client-detail-access';

export async function AgentRenewalsPage({
  locale,
  search,
  filters,
}: {
  locale: string;
  search?: string;
  filters: ReactNode;
}) {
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
  const tDashboard = await getTranslations({ locale, namespace: 'agent.dashboardV2' });
  const result = await getAgentRenewals({ ...authorized, search }).then(
    clients => ({ status: 'loaded', clients }) as const,
    () => ({ status: 'failed' }) as const
  );
  const clients = result.status === 'loaded' ? result.clients : null;

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]" data-testid="agent-renewals-view">
      <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal">
        <Link href="/agent/clients">{tDashboard('viewAllClients')}</Link>
      </Button>
      <PageHead title={tHome('renewals')} />
      {filters}
      <section className="min-w-0 rounded-panel border bg-card p-4">
        {clients === null && <p role="alert">{t('readFailed')}</p>}
        {clients?.length === 0 && <p>{t('empty')}</p>}
        {!!clients?.length && (
          <RowList data-testid="agent-renewal-list">
            {clients.map(client => {
              const segment = toLinkPathSegment(client.id, ['new']);
              return (
                <Row
                  key={client.id}
                  title={client.name || client.email}
                  detail={client.name ? client.email : undefined}
                  status={
                    <Status tone="waiting" className="max-w-full whitespace-normal">
                      {t('lastDay', {
                        date: formatLastCoveredDay(client.end, locale, '-', client.start),
                      })}
                    </Status>
                  }
                  href={segment ? `/agent/clients/${segment}` : undefined}
                  linkAs={Link}
                  className="[&>[data-slot=status]]:shrink [&>[data-slot=status]]:[overflow-wrap:anywhere]"
                />
              );
            })}
          </RowList>
        )}
      </section>
    </div>
  );
}
