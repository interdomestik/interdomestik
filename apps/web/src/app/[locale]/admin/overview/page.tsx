import { listFailedNotificationDeliveries } from '@/actions/notification-deliveries';
import { OFFICE_FORM } from '@/components/office/office-form';
import officeList from '@/components/ops/office-list.module.css';
import { getSessionSafe } from '@/components/shell/session';
import {
  getAdminOverviewData,
  type AdminOverviewReadModel,
} from '@/features/admin/overview/server/get-admin-overview-data';
import { Link } from '@/i18n/routing';
import { toLinkPathSegment } from '@/lib/link-path-segment';
import { localizeSeededBranchName } from '@/lib/localize-seeded-branch-name';
import { authorizeSessionUserTenant } from '@/lib/tenant-authority.server';
import { formatNumber } from '@/lib/utils/number';
import { PageHead } from '@interdomestik/ui';
import { ChevronDown, MailX } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import styles from './admin-home.module.css';
import { AdminOverviewPhaseRows } from './admin-overview-phase-rows';
import { AdminHomePanel, AdminHomeHero } from './admin-home-parts';
import { AdminHomePayments } from './admin-home-payments';

const UNASSIGNED_QUEUE = '/admin/claims?status=active&assigned=unassigned';
const FAILED_QUEUE = '/admin/failed-deliveries';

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
    listFailedNotificationDeliveries({ status: 'failed', limit: 50 }),
    getTranslations({ locale }),
  ]);

  // Only the first page without a next cursor proves the total of the failed queue.
  const deliveries = failedDeliveries.success ? failedDeliveries.data : undefined;
  const failedLabel = copy('admin.sidebar.failedDeliveries');
  const failedTotal = deliveries?.cursor === null ? deliveries.items.length : null;
  const failedCount = failedTotal === null ? null : formatNumber(failedTotal, locale);
  const failedDeliveryMessage = () => {
    if (!deliveries) {
      return copy('admin.failedDeliveries.load_error');
    }
    if (failedTotal === 0) {
      return copy('admin.failedDeliveries.empty');
    }
    return undefined;
  };
  const failedMessage = failedDeliveryMessage();
  const paymentLabel = copy('admin.leads.overview.title');
  const { unassignedClaims, paymentVerification } = overview.queueCounts;
  const oldest = overview.oldestUnassignedClaim;
  const segment = oldest && toLinkPathSegment(oldest.id);
  const primaryAction = () => {
    if (oldest) {
      return {
        title: oldest.title,
        badge: copy('nav.office.adminOverview.unassigned', { count: unassignedClaims }),
        href: segment ? `/admin/claims/${segment}` : UNASSIGNED_QUEUE,
        label: segment ? copy('dashboard.member_assistance.primary.openCase') : copy('common.view'),
      };
    }
    if (paymentVerification !== 0) {
      return { title: paymentLabel, href: '/admin/leads', label: copy('common.view') };
    }
    if (!deliveries || deliveries.items.length > 0) {
      return {
        title: failedLabel,
        href: FAILED_QUEUE,
        label: copy('common.view'),
        message: failedMessage,
      };
    }
    return {
      title: copy('nav.office.adminOverview.calm'),
      href: '/admin/claims',
      label: copy('claims.detail.continuity.backToCases'),
    };
  };
  const primary = primaryAction();

  return (
    <div
      {...OFFICE_FORM}
      className={`${officeList.targets} ${styles.home}`}
      data-testid="admin-home-ready"
    >
      <PageHead title={copy('nav.office.adminOverview.title')} />

      <div className={styles.columns}>
        <div className={styles.work}>
          <AdminHomeHero {...primary} />
          <AdminHomePayments
            rows={overview.verificationPreview}
            count={paymentVerification}
            title={paymentLabel}
            pendingLabel={copy('admin.leads.overview.pending')}
            needsInfoLabel={copy('admin.leads.status.needs_info')}
            emptyLabel={copy('admin.leads.empty_state')}
            listLabel={copy('nav.office.adminOverview.openList')}
            locale={locale}
          />
        </div>
        <div className={styles.work}>
          <AdminHomePanel
            icon={MailX}
            title={failedLabel}
            count={failedCount}
            testId="admin-home-failed"
          >
            {failedMessage && <p>{failedMessage}</p>}
            <Link href={FAILED_QUEUE} prefetch={false} className={styles.listLink}>
              {copy('nav.office.adminOverview.openList')}
            </Link>
          </AdminHomePanel>
          <AdminOverviewPhaseRows
            rows={overview.claimsByStage}
            title={copy('nav.office.adminOverview.byStage')}
            emptyLabel={t('empty.noActiveClaims')}
            unknownLabel={copy('admin.claims_page.source.unknown')}
            locale={locale}
          />
        </div>
      </div>

      <OverviewSummary
        overview={overview}
        t={t}
        locale={locale}
        label={copy('nav.overview')}
        unassignedLabel={oldest ? undefined : copy('admin.claims_page.case_list.turn.unassigned')}
      />
    </div>
  );
}

type OverviewT = Awaited<ReturnType<typeof getTranslations<'admin.dashboardOverview'>>>;

function OverviewSummary({
  overview,
  t,
  locale,
  label,
  unassignedLabel,
}: Readonly<{
  overview: AdminOverviewReadModel;
  t: OverviewT;
  locale: string;
  label: string;
  unassignedLabel?: string;
}>) {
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
        {unassignedLabel && (
          <Link href={UNASSIGNED_QUEUE} className={styles.listLink} prefetch={false}>
            {unassignedLabel}
          </Link>
        )}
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
