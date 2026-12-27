import { listFailedNotificationDeliveries } from '@/actions/notification-deliveries';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OfficeNextAction } from '@/components/office/office-next-action';
import officeList from '@/components/ops/office-list.module.css';
import { getSessionSafe } from '@/components/shell/session';
import {
  getAdminOverviewData,
  type AdminOverviewReadModel,
} from '@/features/admin/overview/server/get-admin-overview-data';
import { Link } from '@/i18n/routing';
import { localizeSeededBranchName } from '@/lib/localize-seeded-branch-name';
import { authorizeSessionUserTenant } from '@/lib/tenant-authority.server';
import { formatNumber } from '@/lib/utils/number';
import { Button, PageHead } from '@interdomestik/ui';
import { ArrowRight, ChevronDown, CreditCard, MailX, UserPlus } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import styles from './admin-home.module.css';
import { AdminOverviewPhaseRows } from './admin-overview-phase-rows';

export default async function AdminOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'admin.dashboardOverview' });

  const session = await getSessionSafe('AdminOverviewPage');
  if (!session) return notFound();

  if (session.user.role === 'branch_manager') {
    const branchId = session.user.branchId?.trim();
    if (!branchId) return notFound();
    return redirect(`/${locale}/admin/branches/${encodeURIComponent(branchId)}`);
  }

  if (
    session.user.role !== 'admin' &&
    session.user.role !== 'super_admin' &&
    session.user.role !== 'tenant_admin'
  ) {
    return notFound();
  }

  const authority = await authorizeSessionUserTenant(session.user.id);
  if (!authority) return notFound();

  const [overview, failedDeliveries, copy] = await Promise.all([
    getAdminOverviewData(authority),
    listFailedNotificationDeliveries({ limit: 50 }),
    getTranslations({ locale }),
  ]);

  // A successful first page without a next cursor covers the entire failed-deliveries list.
  const deliveries = failedDeliveries.success ? failedDeliveries.data : undefined;
  const { unassignedClaims, paymentVerification } = overview.queueCounts;
  const failedQueue = {
    href: '/admin/failed-deliveries',
    label: copy('admin.failedDeliveries.title'),
    Icon: MailX,
    count: deliveries?.cursor === null ? formatNumber(deliveries.items.length, locale) : null,
    hasItems: (deliveries?.items.length ?? 0) > 0,
  };

  const queues = [
    {
      href: '/admin/claims?status=active&assigned=unassigned',
      label: copy('admin.claims_page.case_list.turn.unassigned'),
      Icon: UserPlus,
      count: formatNumber(unassignedClaims, locale),
      hasItems: unassignedClaims > 0,
    },
    {
      href: '/admin/leads',
      label: copy('admin.leads.title'),
      Icon: CreditCard,
      count:
        paymentVerification === '100+'
          ? paymentVerification
          : formatNumber(paymentVerification, locale),
      hasItems: paymentVerification !== 0,
    },
    failedQueue,
  ];

  const firstNonemptyQueue = queues.find(queue => queue.hasItems);
  const failedReadBlocksFallback = !firstNonemptyQueue && !deliveries;
  const nextAction =
    firstNonemptyQueue ??
    (failedReadBlocksFallback
      ? failedQueue
      : {
          href: '/admin/claims',
          label: copy('claims.detail.continuity.backToCases'),
          count: null,
        });

  return (
    <div
      {...OFFICE_FORM}
      className={`${officeList.targets} ${styles.home}`}
      data-testid="admin-home-ready"
    >
      <PageHead title={t('title')} />

      <div className={styles.columns}>
        <div className={styles.work}>
          <OfficeNextAction testId="admin-home-primary">
            <h2 id="admin-home-action-title">
              {nextAction.label}
              {nextAction.count !== null && (
                <>
                  {' '}
                  · <span className="tabular-nums">{nextAction.count}</span>
                </>
              )}
            </h2>
            {failedReadBlocksFallback && <p>{copy('admin.failedDeliveries.load_error')}</p>}
            <Button asChild className="min-h-11 gap-2 py-2 text-start">
              <Link
                href={nextAction.href}
                aria-labelledby="admin-home-action-label admin-home-action-title"
              >
                <ArrowRight aria-hidden="true" className="shrink-0" />
                <span id="admin-home-action-label">{copy('common.view')}</span>
              </Link>
            </Button>
          </OfficeNextAction>

          <ul className={styles.work}>
            {queues
              .filter(queue => queue.href !== nextAction.href)
              .map(({ href, label, Icon, count }) => (
                <li className={officeList.panel} key={href}>
                  <Link href={href} className={`${styles.target} ${styles.queue}`} prefetch={false}>
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                    {count !== null && <strong className={styles.figure}>{count}</strong>}
                  </Link>
                </li>
              ))}
          </ul>
        </div>

        <AdminOverviewPhaseRows
          rows={overview.claimsByStage}
          title={t('sections.byStage')}
          emptyLabel={t('empty.noActiveClaims')}
          unknownLabel={copy('admin.claims_page.source.unknown')}
          locale={locale}
        />
      </div>

      <OverviewSummary overview={overview} t={t} locale={locale} label={copy('nav.overview')} />
    </div>
  );
}

type OverviewT = Awaited<ReturnType<typeof getTranslations<'admin.dashboardOverview'>>>;

function OverviewSummary({
  overview,
  t,
  locale,
  label,
}: Readonly<{ overview: AdminOverviewReadModel; t: OverviewT; locale: string; label: string }>) {
  const kpis = [
    { id: 'members', label: t('kpis.members'), count: overview.kpis.totalMembers },
    { id: 'agents', label: t('kpis.agents'), count: overview.kpis.totalAgents },
    { id: 'active-claims', label: t('kpis.activeClaims'), count: overview.kpis.totalActiveClaims },
    { id: 'updated-24h', label: t('kpis.updated24h'), count: overview.kpis.claimsUpdatedLast24h },
  ];

  return (
    <details className={officeList.panel} data-testid="admin-home-summary">
      <summary className={`${styles.target} ${styles.summary}`}>
        <span>{label}</span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className={styles.summaryContent}>
        <div className={styles.kpis} data-testid="admin-overview-kpis">
          {kpis.map(({ id, label, count }) => (
            <article key={id} data-testid={`admin-overview-kpi-${id}`}>
              <p>{label}</p>
              <p className="text-xl font-semibold tabular-nums">{formatNumber(count, locale)}</p>
            </article>
          ))}
        </div>
        <section data-testid="admin-overview-by-branch">
          <h2>{t('sections.byBranch')}</h2>
          {overview.claimsByBranch.length > 0 ? (
            <ul>
              {overview.claimsByBranch.map(item => (
                <li
                  key={`${item.branchId ?? 'unassigned'}-${item.branchName}`}
                  className={styles.branchRow}
                  data-testid="admin-overview-branch-row"
                >
                  <span>{localizeSeededBranchName(item.branchName, locale)}</span>
                  <span className="tabular-nums">{formatNumber(item.count, locale)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p data-testid="admin-overview-branch-empty">{t('empty.noBranchAccumulation')}</p>
          )}
        </section>
      </div>
    </details>
  );
}
