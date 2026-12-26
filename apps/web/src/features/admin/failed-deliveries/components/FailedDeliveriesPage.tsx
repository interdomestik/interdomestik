import { CaseListState } from '@/components/office/case-list-state';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OpsTable } from '@/components/ops/OpsTable';
import { Button, PageHead } from '@interdomestik/ui';
import { listFailedNotificationDeliveries } from '@/actions/notification-deliveries';
import { canAccessAdminUsers } from '@/features/admin/access/admin-capabilities';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDateTime } from '@/lib/utils/date';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { RedriveDeliveryButton } from './RedriveDeliveryButton';
import { RedriveResults } from './RedriveResults';
import { parseFailedDeliveriesCursor } from './failed-deliveries-cursor';

const PAGE_SIZE = 50;

/**
 * `/admin/failed-deliveries`: the roles the list/redrive actions admit (admin, tenant_admin,
 * super_admin) see the failed message deliveries of their tenant; everyone else gets a 404.
 * Message bodies, e-mail addresses and error details are never shown.
 */
export async function FailedDeliveriesPage({
  locale,
  cursorInput,
}: Readonly<{
  locale: string;
  cursorInput?: Readonly<{ createdAt?: string | string[]; id?: string | string[] }>;
}>): Promise<React.JSX.Element> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || !canAccessAdminUsers(session.user.role)) notFound();
  const t = await getTranslations({ locale, namespace: 'admin.failedDeliveries' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });
  const cursor = parseFailedDeliveriesCursor(cursorInput);
  const result = cursor.success
    ? await listFailedNotificationDeliveries({
        limit: PAGE_SIZE,
        ...(cursor.data ? { cursor: cursor.data } : {}),
      })
    : { success: false as const };
  const items = result.success ? (result.data?.items ?? []) : [];
  const nextCursor = result.success ? result.data?.cursor : null;
  // Only a later page the action actually read; a refused or failed read keeps the single retry.
  const laterPage = result.success && cursor.success && cursor.data !== undefined;
  const nextQuery = nextCursor
    ? new URLSearchParams({ beforeCreatedAt: nextCursor.createdAt, beforeId: nextCursor.id })
    : null;

  return (
    <div {...OFFICE_FORM} className="space-y-3" data-testid="failed-deliveries-page">
      <PageHead title={t('title')} description={t('subtitle')} />
      <RedriveResults>
        <FailedDeliveriesContent
          ok={result.success}
          items={items}
          laterPage={laterPage}
          locale={locale}
          t={t}
        />
        {(nextQuery || laterPage) && (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {nextQuery && (
              <Link
                href={`/admin/failed-deliveries?${nextQuery.toString()}`}
                data-testid="failed-deliveries-next"
                className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
              >
                {tCommon('next')}
              </Link>
            )}
            {laterPage && (
              <Link
                href="/admin/failed-deliveries"
                data-testid="failed-deliveries-first-page"
                className="inline-flex min-h-11 max-w-full items-center rounded-md font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
              >
                {t('first_page')}
              </Link>
            )}
          </div>
        )}
      </RedriveResults>
    </div>
  );
}

type DeliveryT = Awaited<ReturnType<typeof getTranslations<'admin.failedDeliveries'>>>;
type Delivery = NonNullable<
  Extract<Awaited<ReturnType<typeof listFailedNotificationDeliveries>>, { success: true }>['data']
>['items'][number];

function FailedDeliveriesContent({
  ok,
  items,
  laterPage,
  locale,
  t,
}: Readonly<{ ok: boolean; items: Delivery[]; laterPage: boolean; locale: string; t: DeliveryT }>) {
  if (!ok) {
    return (
      <CaseListState
        kind="failed"
        title={t('load_error')}
        testId="failed-deliveries-error"
        action={
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/admin/failed-deliveries" data-testid="failed-deliveries-retry">
              {t('retry')}
            </Link>
          </Button>
        }
      />
    );
  }
  if (items.length === 0) {
    return (
      <CaseListState
        kind="empty"
        title={laterPage ? t('end_of_list') : t('empty')}
        testId="failed-deliveries-empty"
      />
    );
  }
  return (
    <div data-testid="failed-deliveries-list">
      <OpsTable
        mobileCards="actions"
        rowLayout="amount-actions"
        columns={(['claim', 'channel', 'failed_at', 'attempts'] as const).map(key => ({
          key,
          header: t(`columns.${key}`),
        }))}
        rows={items.map(item => deliveryRow(item, locale, t))}
        actionsHeader={t('send_again')}
        emptyLabel={t('empty')}
        rowTestId="failed-delivery-row"
      />
    </div>
  );
}

function deliveryRow(item: Delivery, locale: string, t: DeliveryT) {
  const claimSegment = toLinkPathSegment(item.claimId);
  const claimTestId = `failed-delivery-claim-${item.id}`;
  const channel = t(`channels.${item.channel}`);
  const kind = t(`kinds.${item.kind}`);
  return {
    id: item.id,
    cells: [
      <div key="claim">
        {/* The case screen authorizes itself. */}
        {claimSegment === null ? (
          <span data-testid={claimTestId} className="font-medium">
            {item.claimId}
          </span>
        ) : (
          <Link
            href={`/admin/claims/${claimSegment}`}
            aria-label={t('open_claim', { id: item.claimId })}
            data-testid={claimTestId}
            className="inline-flex min-h-11 max-w-full items-center rounded-md font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
          >
            {item.claimId}
          </Link>
        )}
        <div className="text-sm text-muted-foreground">{kind}</div>
      </div>,
      channel,
      formatPilotDateTime(item.terminalAt ?? item.createdAt, locale, '-'),
      <span key="attempts" className="tabular-nums">
        {item.attempts}
      </span>,
    ],
    actions: (
      <RedriveDeliveryButton
        id={item.id}
        messageContext={
          <div className="space-y-1 text-sm">
            <p>
              {t('columns.claim')} {item.claimId}
            </p>
            <p>
              {kind} · {channel}
            </p>
          </div>
        }
      />
    ),
  };
}
