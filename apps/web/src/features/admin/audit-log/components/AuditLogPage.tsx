import { listAuditLog } from '@/actions/audit-log';
import { CaseListState } from '@/components/office/case-list-state';
import styles from '@/components/office/claims-filters.module.css';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OpsTable } from '@/components/ops/OpsTable';
import { Button, Input, PageHead } from '@interdomestik/ui';
import { canAccessAuditLog } from '@/features/admin/access/admin-capabilities';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { formatPilotDateTime } from '@/lib/utils/date';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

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
      <CaseListState
        kind="failed"
        title={t('load_error')}
        testId="audit-log-error"
        action={
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/admin/audit-log" data-testid="audit-log-retry">
              {t('retry')}
            </Link>
          </Button>
        }
      />
    );
  }
  if (items.length === 0) {
    return <CaseListState kind="empty" title={t('empty')} testId="audit-log-empty" />;
  }
  return (
    <div data-testid="audit-log-list">
      <OpsTable
        mobileCards
        rowLayout="amount-actions"
        columns={(['when', 'actor', 'action', 'record', 'branch'] as const).map(key => ({
          key,
          header: t(`columns.${key}`),
        }))}
        rows={items.map(item => ({
          id: item.id,
          cells: [
            formatPilotDateTime(item.createdAt, locale, '-'),
            <div key="actor">
              <span className="font-medium">
                {item.actorName ?? item.actorId ?? t('system_actor')}
              </span>
              {item.actorRole && (
                <div className="text-sm text-muted-foreground">{item.actorRole}</div>
              )}
            </div>,
            <span key="action" className="tabular-nums">
              {item.action}
            </span>,
            <div key="record">
              {item.entityType}
              {item.entityId && (
                <div className="text-sm text-muted-foreground">{item.entityId}</div>
              )}
            </div>,
            item.branchName ?? t('no_branch'),
          ],
        }))}
        emptyLabel={t('empty')}
        rowTestId="audit-log-row"
      />
    </div>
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
    <div {...OFFICE_FORM} className="space-y-3" data-testid="audit-log-page">
      <PageHead title={t('title')} description={t('subtitle')} />
      <div className={`${styles.bar} ${styles.joined}`} data-slot="filter-bar">
        <form
          method="get"
          action=""
          className="flex flex-wrap items-end gap-2"
          data-testid="audit-log-filters"
        >
          <div className="grid min-w-0 gap-1">
            <label htmlFor="audit-log-action" className="text-sm font-medium">
              {t('filters.action')}
            </label>
            <select
              id="audit-log-action"
              name="action"
              defaultValue={filters.action ?? ''}
              className="min-h-11 w-full rounded-md border bg-background px-3"
            >
              <option value="">{t('filters.all_actions')}</option>
              {actions.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid min-w-0 gap-1">
            <label htmlFor="audit-log-from" className="text-sm font-medium">
              {t('filters.from')}
            </label>
            <Input
              id="audit-log-from"
              name="from"
              type="date"
              defaultValue={filters.from ?? ''}
              className="min-h-11 w-full rounded-md border bg-background px-3"
            />
          </div>
          <div className="grid min-w-0 gap-1">
            <label htmlFor="audit-log-to" className="text-sm font-medium">
              {t('filters.to')}
            </label>
            <Input
              id="audit-log-to"
              name="to"
              type="date"
              defaultValue={filters.to ?? ''}
              className="min-h-11 w-full rounded-md border bg-background px-3"
            />
          </div>
          <Button type="submit" data-testid="audit-log-apply">
            {t('filters.apply')}
          </Button>
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/admin/audit-log" data-testid="audit-log-reset">
              {t('filters.reset')}
            </Link>
          </Button>
        </form>
      </div>
      {content}
      {nextQuery && (
        <Link
          href={`/admin/audit-log?${nextQuery.toString()}`}
          data-testid="audit-log-next"
          className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
        >
          {tCommon('next')}
        </Link>
      )}
    </div>
  );
}
