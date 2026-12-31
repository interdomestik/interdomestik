import { listFailedNotificationDeliveries } from '@/actions/notification-deliveries';
import { readRenewalNoticeAttention } from '@/actions/renewal-notice-attention';
import { CaseListState } from '@/components/office/case-list-state';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OfficeTable } from '@/components/office/office-table';
import { canAccessAdminUsers } from '@/features/admin/access/admin-capabilities';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDateTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { ROLES } from '@interdomestik/shared-auth';
import { Button, PageHead } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { parseFailedDeliveriesCursor, type DeliveryQuery } from './failed-deliveries-cursor';
import { RedriveDeliveryButton } from './RedriveDeliveryButton';
import { RedriveResults } from './RedriveResults';
import { RenewalNoticeAttentionPanel } from './RenewalNoticeAttentionPanel';
import { readRenewalNoticePanel } from './renewal-notice-attention-result';

const PAGE_SIZE = 25;
const path = '/admin/failed-deliveries';
const linkStyle =
  'inline-flex min-h-11 max-w-full items-center rounded-md font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline';

export async function FailedDeliveriesPage({
  locale,
  cursorInput,
}: Readonly<{
  locale: string;
  cursorInput?: DeliveryQuery;
}>): Promise<React.JSX.Element> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || !canAccessAdminUsers(session.user.role)) notFound();
  const t = await getTranslations({ locale, namespace: 'admin.failedDeliveries' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });
  const cursor = parseFailedDeliveriesCursor(cursorInput);
  const { status } = cursor;
  const firstHref = status === 'failed' ? path : `${path}?status=${status}`;
  const renewalNotices =
    session.user.role === ROLES.tenant_admin
      ? await readRenewalNoticePanel(readRenewalNoticeAttention)
      : 'denied';
  const result = cursor.success
    ? await listFailedNotificationDeliveries({
        limit: PAGE_SIZE,
        status,
        ...(cursor.data ? { cursor: cursor.data } : {}),
      })
    : { success: false as const };
  const items = result.success ? (result.data?.items ?? []) : [];
  const next = result.success ? result.data?.cursor : null;
  const laterPage = result.success && cursor.success && cursor.data !== undefined;
  const nextQuery =
    next &&
    new URLSearchParams({
      status,
      beforeCreatedAt: next.createdAt,
      beforeId: next.id,
      beforeRank: String(next.rank),
      beforeStatus: next.status,
    });

  return (
    <div {...OFFICE_FORM} className="space-y-3" data-testid="failed-deliveries-page">
      <PageHead title={t('title')} description={t('subtitle')} />
      {renewalNotices !== 'denied' && (
        <RenewalNoticeAttentionPanel
          initial={{ result: renewalNotices }}
          readAction={readRenewalNoticeAttention}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {(['failed', 'unconfirmed'] as const).map(view => (
          <Button
            key={view}
            asChild
            variant={status === view ? 'default' : 'outline'}
            className="min-h-11"
          >
            <Link
              href={`${path}?status=${view}`}
              aria-current={status === view ? 'page' : undefined}
              data-testid={`failed-deliveries-view-${view}`}
            >
              {t(`views.${view}`)}
            </Link>
          </Button>
        ))}
      </div>
      <RedriveResults>
        <FailedDeliveriesContent
          ok={result.success}
          items={items}
          laterPage={laterPage}
          locale={locale}
          t={t}
          firstHref={firstHref}
          unconfirmed={status === 'unconfirmed'}
        />
        {(nextQuery || laterPage) && (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {nextQuery && (
              <Link
                href={`${path}?${nextQuery.toString()}`}
                data-testid="failed-deliveries-next"
                className={linkStyle}
              >
                {tCommon('next')}
              </Link>
            )}
            {laterPage && (
              <Link
                href={firstHref}
                data-testid="failed-deliveries-first-page"
                className={linkStyle}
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
  firstHref,
  unconfirmed,
}: Readonly<{
  ok: boolean;
  items: Delivery[];
  laterPage: boolean;
  locale: string;
  t: DeliveryT;
  firstHref: string;
  unconfirmed: boolean;
}>) {
  if (!ok) {
    return (
      <CaseListState
        kind="failed"
        title={t('load_error')}
        testId="failed-deliveries-error"
        action={
          <Button asChild variant="outline" className="min-h-11">
            <Link href={firstHref} data-testid="failed-deliveries-retry">
              {t('retry')}
            </Link>
          </Button>
        }
      />
    );
  }
  if (items.length === 0) {
    const empty = unconfirmed ? 'empty_unconfirmed' : 'empty';
    return (
      <CaseListState
        kind="empty"
        title={t(laterPage ? 'end_of_list' : empty)}
        testId="failed-deliveries-empty"
      />
    );
  }
  const columns = (['kind', 'cause', 'channel', 'failed_at', 'attempts'] as const).map(key => ({
    key,
    label: t(`columns.${key}`),
    isAction: false,
  }));
  return (
    <OfficeTable
      caption={t('title')}
      testId="failed-deliveries-list"
      rowTestId="failed-delivery-row"
      columns={
        !unconfirmed && items.some(item => item.redrive)
          ? [...columns, { key: 'redrive', label: t('send_again'), isAction: true }]
          : columns
      }
      rows={items.map(item => deliveryRow(item, locale, t, !unconfirmed))}
    />
  );
}

function deliveryRow(item: Delivery, locale: string, t: DeliveryT, showRedrive: boolean) {
  const channel = t(`channels.${item.channel}`);
  const kind = t(`kinds.${item.kind}`);
  return {
    key: `${item.rank}:${item.id}`,
    cells: {
      kind: (
        <div>
          <DeliveryClaimLink item={item} t={t} />
          <div className={item.claimId === null ? 'font-medium' : 'text-sm text-muted-foreground'}>
            {kind}
          </div>
        </div>
      ),
      cause: t(`causes.${item.cause}`),
      channel,
      failed_at: formatPilotDateTime(item.terminalAt ?? item.createdAt, locale, '-'),
      attempts: <span className="tabular-nums">{formatNumber(item.attempts, locale)}</span>,
      redrive: showRedrive && item.redrive && item.claimId !== null && (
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
    },
  };
}

function DeliveryClaimLink({ item, t }: Readonly<{ item: Delivery; t: DeliveryT }>) {
  if (item.claimId === null) return null;
  const segment = toLinkPathSegment(item.claimId);
  const testId = `failed-delivery-claim-${item.id}`;
  if (segment === null)
    return (
      <span data-testid={testId} className="font-medium">
        {item.claimId}
      </span>
    );
  return (
    <Link
      href={`/admin/claims/${segment}`}
      aria-label={t('open_claim', { id: item.claimId })}
      data-testid={testId}
      className={linkStyle}
    >
      {item.claimId}
    </Link>
  );
}
