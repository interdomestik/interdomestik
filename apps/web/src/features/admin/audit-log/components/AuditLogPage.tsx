import { listAuditLog } from '@/actions/audit-log';
import { CaseListState } from '@/components/office/case-list-state';
import styles from '@/components/office/claims-filters.module.css';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OpsTable } from '@/components/ops/OpsTable';
import { Button, Input, PageHead } from '@interdomestik/ui';
import { canAccessAuditLog } from '@/features/admin/access/admin-capabilities';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDateTime } from '@/lib/utils/date';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import {
  AuditCodeLabel,
  auditCodeKey,
  otherAuditActionKey,
  type AuditCodeTranslator,
} from './audit-code-labels';
import {
  buildAuditLogQuery,
  parseAuditLogSearch,
  type AuditLogSearchInput,
} from './audit-log-query';

const PAGE_SIZE = 50;

type AuditLogT = Awaited<ReturnType<typeof getTranslations<'admin.auditLog'>>>;
type AuditLogRow = NonNullable<
  Extract<Awaited<ReturnType<typeof listAuditLog>>, { success: true }>['data']
>['items'][number];

function AuditLogRecord({
  item,
  t,
  currentQuery,
  translateCode,
}: Readonly<{
  item: AuditLogRow;
  t: AuditLogT;
  currentQuery: string;
  translateCode: AuditCodeTranslator;
}>) {
  const { entityId, entityType } = item;
  const isPayment =
    entityType === 'payment_attempt' && entityId && toLinkPathSegment(entityId) === entityId;
  const proofQuery = new URLSearchParams(currentQuery);
  if (isPayment) {
    proofQuery.set('selected', entityId);
    proofQuery.set('audit', '1');
  }

  return (
    <div>
      <AuditCodeLabel field="entityType" code={entityType} translate={translateCode} />
      {entityId && <div className="break-all text-sm text-muted-foreground">{entityId}</div>}
      {isPayment && (
        <Link
          href={`/admin/leads?${proofQuery}`}
          prefetch={false}
          className="inline-flex min-h-11 min-w-11 items-center font-medium text-primary underline"
          data-testid="audit-log-payment-proof"
        >
          {t('view_proof')}
        </Link>
      )}
    </div>
  );
}

function AuditLogContent({
  ok,
  items,
  t,
  locale,
  currentQuery,
  translateCode,
}: Readonly<{
  ok: boolean;
  items: AuditLogRow[];
  t: AuditLogT;
  locale: string;
  currentQuery: string;
  translateCode: AuditCodeTranslator;
}>) {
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
                <div className="text-sm text-muted-foreground">
                  <AuditCodeLabel
                    field="actorRole"
                    code={item.actorRole}
                    translate={translateCode}
                  />
                </div>
              )}
            </div>,
            <span key="action" className="tabular-nums">
              <AuditCodeLabel field="action" code={item.action} translate={translateCode} />
            </span>,
            <AuditLogRecord
              key="record"
              item={item}
              t={t}
              currentQuery={currentQuery}
              translateCode={translateCode}
            />,
            item.branchName ?? t('no_branch'),
          ],
        }))}
        emptyLabel={t('empty')}
        rowTestId="audit-log-row"
      />
    </div>
  );
}

function readAuditLog(parsed: ReturnType<typeof parseAuditLogSearch>) {
  if (!parsed.success) return Promise.resolve({ success: false as const });
  const { action, from, to } = parsed.filters;
  return listAuditLog({
    limit: PAGE_SIZE,
    ...(parsed.cursor ? { cursor: parsed.cursor } : {}),
    ...(action ? { action } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  });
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
  const [t, translateCode] = await Promise.all([
    getTranslations({ locale, namespace: 'admin.auditLog' }),
    getTranslations({ locale }),
  ]);
  const parsed = parseAuditLogSearch(search);
  const result = await readAuditLog(parsed);
  const items = result.success ? (result.data?.items ?? []) : [];
  const actions = result.success ? (result.data?.actions ?? []) : [];
  const nextCursor = result.success ? result.data?.cursor : null;
  const { filters, cursor } = parsed.success ? parsed : { filters: {}, cursor: undefined };
  const nextQuery = nextCursor ? buildAuditLogQuery(filters, nextCursor) : null;
  const currentQuery = buildAuditLogQuery(filters, cursor).toString();
  const content = (
    <AuditLogContent
      ok={result.success}
      items={items}
      t={t}
      locale={locale}
      currentQuery={currentQuery}
      translateCode={translateCode}
    />
  );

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
          <div className="grid min-w-0 max-w-full gap-1">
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
              {actions.map(code => {
                const key = auditCodeKey('action', code);
                return (
                  <option key={code} value={code}>
                    {key
                      ? translateCode(key)
                      : [translateCode(otherAuditActionKey), code].join(' · ')}
                  </option>
                );
              })}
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
          {translateCode('common.next')}
        </Link>
      )}
    </div>
  );
}
