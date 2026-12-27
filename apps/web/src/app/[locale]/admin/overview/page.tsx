import { listFailedNotificationDeliveries } from '@/actions/notification-deliveries';
import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { OFFICE_FORM } from '@/components/office/office-form';
import { OfficeNextAction } from '@/components/office/office-next-action';
import officeList from '@/components/ops/office-list.module.css';
import { getSessionSafe } from '@/components/shell/session';
import {
  LIFECYCLE_STAGE_STATUSES,
  STATUS_TO_LIFECYCLE,
  type LifecycleStage,
} from '@/features/admin/claims/types';
import {
  getAdminOverviewData,
  type AdminOverviewReadModel,
} from '@/features/admin/overview/server/get-admin-overview-data';
import { Link } from '@/i18n/routing';
import { localizeSeededBranchName } from '@/lib/localize-seeded-branch-name';
import { authorizeSessionUserTenant } from '@/lib/tenant-authority.server';
import { formatNumber } from '@/lib/utils/number';
import { Button, PageHead } from '@interdomestik/ui';
import { ArrowRight, ChevronDown, CircleHelp, CreditCard, MailX, UserPlus } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import styles from './admin-home.module.css';

/**
 * The claims-list lifecycle filter whose statuses are exactly this one status, so the linked
 * queue shows the same claims the row counts. Statuses that share a filter with another status
 * (e.g. submitted with draft) stay unlinked rather than point at a larger list.
 */
function exactLifecycleQueueStage(status: string): LifecycleStage | null {
  if (!Object.hasOwn(STATUS_TO_LIFECYCLE, status)) return null;
  const stage = STATUS_TO_LIFECYCLE[status as keyof typeof STATUS_TO_LIFECYCLE];
  const statuses: readonly string[] = LIFECYCLE_STAGE_STATUSES[stage];
  return statuses.length === 1 && statuses[0] === status ? stage : null;
}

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
  const failedCount =
    deliveries?.cursor === null && deliveries.items.length > 0
      ? formatNumber(deliveries.items.length, locale)
      : null;

  const queues = [
    {
      href: '/admin/claims?status=active&assigned=unassigned',
      label: copy('admin.claims_page.case_list.turn.unassigned'),
      Icon: UserPlus,
      count: null,
    },
    {
      href: '/admin/leads',
      label: copy('admin.leads.title'),
      Icon: CreditCard,
      count: null,
    },
    {
      href: '/admin/failed-deliveries',
      label: copy('admin.failedDeliveries.title'),
      Icon: MailX,
      count: failedCount,
    },
  ];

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
            <h2 id="admin-home-action-title">{copy('claims.detail.continuity.backToCases')}</h2>
            <Button asChild className="min-h-11 gap-2 py-2 text-start">
              <Link
                href="/admin/claims"
                aria-labelledby="admin-home-action-label admin-home-action-title"
              >
                <ArrowRight aria-hidden="true" className="shrink-0" />
                <span id="admin-home-action-label">{copy('common.view')}</span>
              </Link>
            </Button>
          </OfficeNextAction>

          <ul className={styles.work} role="list">
            {queues.map(({ href, label, Icon, count }) => (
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

        <StageRows
          rows={overview.claimsByStage}
          t={t}
          unknownLabel={copy('admin.claims_page.source.unknown')}
          locale={locale}
        />
      </div>

      <OverviewSummary overview={overview} t={t} locale={locale} label={copy('nav.overview')} />
    </div>
  );
}

type OverviewT = Awaited<ReturnType<typeof getTranslations<'admin.dashboardOverview'>>>;

function StageRows({
  rows,
  t,
  unknownLabel,
  locale,
}: Readonly<{
  rows: AdminOverviewReadModel['claimsByStage'];
  t: OverviewT;
  unknownLabel: string;
  locale: string;
}>) {
  const total = rows.reduce((sum, { count }) => sum + count, 0);
  const largest = rows.reduce((max, { count }) => Math.max(max, count), 1);

  return (
    <section
      className={`${officeList.panel} ${styles.phases}`}
      aria-labelledby="admin-home-phases"
      data-testid="admin-overview-by-stage"
    >
      <h2 id="admin-home-phases">
        {t('sections.byStage')} ·{' '}
        <span className="tabular-nums">{formatNumber(total, locale)}</span>
      </h2>
      {rows.length > 0 ? (
        <ul className={styles.phaseRows} role="list">
          {rows.map(({ stage, count }) => {
            const phase = casePhaseFromStatus(stage);
            const queueStage = exactLifecycleQueueStage(stage);
            const label = phase ? (
              <CasePhase phase={phase} turn={null} size="label" />
            ) : (
              <span className={styles.unknown}>
                <CircleHelp aria-hidden="true" />
                <span>{stage === 'unknown' ? unknownLabel : `${unknownLabel} (${stage})`}</span>
              </span>
            );
            return (
              <li key={stage} className={styles.phaseRow} data-testid="admin-overview-stage-row">
                {queueStage ? (
                  <Link
                    href={`/admin/claims?lifecycle=${queueStage}`}
                    className={`${styles.target} ${styles.stageLink}`}
                    data-testid="admin-overview-stage-link"
                    prefetch={false}
                  >
                    {label}
                  </Link>
                ) : (
                  label
                )}
                <meter aria-hidden="true" className={styles.bar} value={count} max={largest} />
                <span className={styles.phaseCount}>{formatNumber(count, locale)}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p data-testid="admin-overview-stage-empty">{t('empty.noActiveClaims')}</p>
      )}
    </section>
  );
}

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
            <ul role="list">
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
