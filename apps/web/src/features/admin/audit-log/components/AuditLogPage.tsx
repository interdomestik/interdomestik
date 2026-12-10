import { listAuditLog } from '@/actions/audit-log';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { canAccessAuditLog } from '@/features/admin/access/admin-capabilities';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { formatPilotDateTime } from '@/lib/utils/date';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import styles from './audit-log.module.css';
import { parseAuditLogSearch, type AuditLogSearchInput } from './audit-log-query';

const PAGE_SIZE = 50;

type AuditLogT = Awaited<ReturnType<typeof getTranslations<'admin.auditLog'>>>;
type AuditLogRow = NonNullable<
  Extract<Awaited<ReturnType<typeof listAuditLog>>, { success: true }>['data']
>['items'][number];

function buildNextQuery(
  filters: { action?: string; from?: string; to?: string },
  cursor: { createdAt: string; id: string }
): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.action) query.set('action', filters.action);
  if (filters.from) query.set('from', filters.from);
  if (filters.to) query.set('to', filters.to);
  query.set('beforeCreatedAt', cursor.createdAt);
  query.set('beforeId', cursor.id);
  return query;
}

function AuditLogContent({
  ok,
  items,
  t,
  locale,
}: Readonly<{ ok: boolean; items: AuditLogRow[]; t: AuditLogT; locale: string }>) {
  if (!ok) {
    return (
      <div
        role="alert"
        data-testid="audit-log-error"
        className={`${styles.state} space-y-2 text-sm`}
      >
        <p>{t('load_error')}</p>
        <Link
          href="/admin/audit-log"
          data-testid="audit-log-retry"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('retry')}
        </Link>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <p data-testid="audit-log-empty" className={`${styles.state} text-sm`}>
        {t('empty')}
      </p>
    );
  }
  return (
    <ul className={styles.list} data-testid="audit-log-list">
      {items.map(item => (
        <li key={item.id} className={styles.row} data-testid="audit-log-row">
          <div>
            <span className={styles.cellLabel}>{t('columns.when')}</span>
            {formatPilotDateTime(item.createdAt, locale, '-')}
          </div>
          <div>
            <span className={styles.cellLabel}>{t('columns.actor')}</span>
            <span className="font-medium">
              {item.actorName ?? item.actorId ?? t('system_actor')}
            </span>
            {item.actorRole && (
              <div className="text-xs text-muted-foreground">{item.actorRole}</div>
            )}
          </div>
          <div>
            <span className={styles.cellLabel}>{t('columns.action')}</span>
            <span className={styles.mono}>{item.action}</span>
          </div>
          <div>
            <span className={styles.cellLabel}>{t('columns.record')}</span>
            {item.entityType}
            {item.entityId && <div className="text-xs text-muted-foreground">{item.entityId}</div>}
          </div>
          <div>
            <span className={styles.cellLabel}>{t('columns.branch')}</span>
            {item.branchName ?? t('no_branch')}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * `/admin/audit-log`: a read-only list of the tenant's audit rows for admin and tenant_admin; every
 * other role gets a 404. Shows who, which action, which record, when and the actor's branch. Only
 * action names and ids are shown, never metadata, message bodies, notes or document contents.
 */
export async function AuditLogPage({
  locale,
  search,
}: Readonly<{ locale: string; search?: AuditLogSearchInput }>): Promise<React.JSX.Element> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || !canAccessAuditLog(session.user.role)) notFound();
  const t = await getTranslations({ locale, namespace: 'admin.auditLog' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });
  const parsed = parseAuditLogSearch(search);
  const result = parsed.success
    ? await listAuditLog({
        limit: PAGE_SIZE,
        ...(parsed.cursor ? { cursor: parsed.cursor } : {}),
        ...(parsed.filters.action ? { action: parsed.filters.action } : {}),
        ...(parsed.filters.from ? { from: parsed.filters.from } : {}),
        ...(parsed.filters.to ? { to: parsed.filters.to } : {}),
      })
    : { success: false as const };
  const items = result.success ? (result.data?.items ?? []) : [];
  const actions = result.success ? (result.data?.actions ?? []) : [];
  const nextCursor = result.success ? result.data?.cursor : null;
  const filters: { action?: string; from?: string; to?: string } = parsed.success
    ? parsed.filters
    : {};
  const nextQuery = nextCursor ? buildNextQuery(filters, nextCursor) : null;
  const content = <AuditLogContent ok={result.success} items={items} t={t} locale={locale} />;

  return (
    <div className="space-y-6" data-testid="audit-log-page">
      <AdminPageHeader title={t('title')} subtitle={t('subtitle')} className={styles.heading} />
      <form method="get" action="" className={styles.filters} data-testid="audit-log-filters">
        <div className={styles.field}>
          <label htmlFor="audit-log-action" className="text-sm font-medium">
            {t('filters.action')}
          </label>
          <select
            id="audit-log-action"
            name="action"
            defaultValue={filters.action ?? ''}
            className={styles.control}
          >
            <option value="">{t('filters.all_actions')}</option>
            {actions.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="audit-log-from" className="text-sm font-medium">
            {t('filters.from')}
          </label>
          <input
            id="audit-log-from"
            name="from"
            type="date"
            defaultValue={filters.from ?? ''}
            className={styles.control}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="audit-log-to" className="text-sm font-medium">
            {t('filters.to')}
          </label>
          <input
            id="audit-log-to"
            name="to"
            type="date"
            defaultValue={filters.to ?? ''}
            className={styles.control}
          />
        </div>
        <button type="submit" className="font-medium text-primary" data-testid="audit-log-apply">
          {t('filters.apply')}
        </button>
        <Link
          href="/admin/audit-log"
          data-testid="audit-log-reset"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('filters.reset')}
        </Link>
      </form>
      {content}
      {nextQuery && (
        <Link
          href={`/admin/audit-log?${nextQuery.toString()}`}
          data-testid="audit-log-next"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {tCommon('next')}
        </Link>
      )}
    </div>
  );
}
