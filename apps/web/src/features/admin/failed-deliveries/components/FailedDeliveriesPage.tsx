import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { listFailedNotificationDeliveries } from '@/actions/notification-deliveries';
import { canAccessAdminUsers } from '@/features/admin/access/admin-capabilities';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDateTime } from '@/lib/utils/date';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import styles from './failed-deliveries.module.css';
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

  let content: React.JSX.Element;
  if (!result.success) {
    content = (
      // A failed load must never read as "nothing failed": say so and offer a retry.
      <div
        role="alert"
        data-testid="failed-deliveries-error"
        className={`${styles.state} space-y-2 text-sm`}
      >
        <p>{t('load_error')}</p>
        <Link
          href="/admin/failed-deliveries"
          data-testid="failed-deliveries-retry"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('retry')}
        </Link>
      </div>
    );
  } else if (items.length === 0) {
    // A later page that comes back empty is the end of the list, not "nothing failed".
    content = (
      <p data-testid="failed-deliveries-empty" className={`${styles.state} text-sm`}>
        {laterPage ? t('end_of_list') : t('empty')}
      </p>
    );
  } else {
    content = (
      <ul className={styles.list} data-testid="failed-deliveries-list">
        {items.map(item => {
          const claimSegment = toLinkPathSegment(item.claimId);
          return (
            <li key={item.id} className={styles.row} data-testid="failed-delivery-row">
              <div>
                <span className={styles.cellLabel}>{t('columns.claim')}</span>
                {/* The case screen authorizes itself; this is only the way there to fix the cause. */}
                {claimSegment === null ? (
                  <span data-testid={`failed-delivery-claim-${item.id}`} className="font-medium">
                    {item.claimId}
                  </span>
                ) : (
                  <Link
                    href={`/admin/claims/${claimSegment}`}
                    aria-label={t('open_claim', { id: item.claimId })}
                    data-testid={`failed-delivery-claim-${item.id}`}
                    className="inline-flex min-h-11 max-w-full items-center rounded-md font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
                  >
                    {item.claimId}
                  </Link>
                )}
                <div className="text-xs text-muted-foreground">{t(`kinds.${item.kind}`)}</div>
              </div>
              <div>
                <span className={styles.cellLabel}>{t('columns.channel')}</span>
                {t(`channels.${item.channel}`)}
              </div>
              <div>
                <span className={styles.cellLabel}>{t('columns.failed_at')}</span>
                {formatPilotDateTime(item.terminalAt ?? item.createdAt, locale, '-')}
              </div>
              <div className={styles.attempts}>
                <span className={styles.cellLabel}>{t('columns.attempts')}</span>
                {item.attempts}
              </div>
              <RedriveDeliveryButton
                id={item.id}
                messageContext={
                  <div className="space-y-1 text-sm">
                    <p>
                      {t('columns.claim')} {item.claimId}
                    </p>
                    <p>
                      {t(`kinds.${item.kind}`)} · {t(`channels.${item.channel}`)}
                    </p>
                  </div>
                }
              />
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-6" data-testid="failed-deliveries-page">
      <AdminPageHeader title={t('title')} subtitle={t('subtitle')} className={styles.heading} />
      <RedriveResults>
        {content}
        {(nextQuery || laterPage) && (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {nextQuery && (
              <Link
                href={`/admin/failed-deliveries?${nextQuery.toString()}`}
                data-testid="failed-deliveries-next"
                className="font-medium text-primary underline-offset-4 hover:underline"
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
