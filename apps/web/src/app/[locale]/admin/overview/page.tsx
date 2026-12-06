import { getAdminOverviewData } from '@/features/admin/overview/server/get-admin-overview-data';
import { getSessionSafe } from '@/components/shell/session';
import { localizeSeededBranchName } from '@/lib/localize-seeded-branch-name';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import styles from './overview-workspace.module.css';

export default async function AdminOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'admin.dashboardOverview' });
  const tClaimStage = await getTranslations({ locale, namespace: 'claims.stage' });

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

  const overview = await getAdminOverviewData({
    role: session.user.role,
    tenantId: session.user.tenantId,
  });

  return (
    <div className={`${styles.workspace} space-y-6`}>
      <header className={`${styles.heading} space-y-1`}>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </header>

      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        data-testid="admin-overview-kpis"
      >
        <article
          className="rounded-lg border bg-white p-4"
          data-testid="admin-overview-kpi-members"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t('kpis.members')}
          </p>
          <p className="mt-2 text-3xl font-semibold">{overview.kpis.totalMembers}</p>
        </article>
        <article className="rounded-lg border bg-white p-4" data-testid="admin-overview-kpi-agents">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t('kpis.agents')}
          </p>
          <p className="mt-2 text-3xl font-semibold">{overview.kpis.totalAgents}</p>
        </article>
        <article
          className="rounded-lg border bg-white p-4"
          data-testid="admin-overview-kpi-active-claims"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t('kpis.activeClaims')}
          </p>
          <p className="mt-2 text-3xl font-semibold">{overview.kpis.totalActiveClaims}</p>
        </article>
        <article
          className="rounded-lg border bg-white p-4"
          data-testid="admin-overview-kpi-updated-24h"
        >
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t('kpis.updated24h')}
          </p>
          <p className="mt-2 text-3xl font-semibold">{overview.kpis.claimsUpdatedLast24h}</p>
        </article>
      </section>

      <section className={styles.summaries}>
        <article
          className="rounded-lg border bg-white p-4"
          data-testid="admin-overview-by-stage"
          aria-labelledby="admin-overview-stage-title"
        >
          <h2 className="text-base font-semibold" id="admin-overview-stage-title">
            {t('sections.byStage')}
          </h2>
          <dl className={styles.counts}>
            {overview.claimsByStage.map(item => (
              <div
                key={item.stage}
                className={styles.countRow}
                data-testid="admin-overview-stage-row"
              >
                <dt className="capitalize">{tClaimStage(item.stage)}</dt>
                <dd>
                  <span>{item.count}</span>
                </dd>
              </div>
            ))}
          </dl>
          {overview.claimsByStage.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="admin-overview-stage-empty">
              {t('empty.noActiveClaims')}
            </p>
          ) : null}
        </article>

        <article
          className="rounded-lg border bg-white p-4"
          data-testid="admin-overview-by-branch"
          aria-labelledby="admin-overview-branch-title"
        >
          <h2 className="text-base font-semibold" id="admin-overview-branch-title">
            {t('sections.byBranch')}
          </h2>
          <dl className={styles.counts}>
            {overview.claimsByBranch.map(item => (
              <div
                key={`${item.branchId ?? 'unassigned'}-${item.branchName}`}
                className={styles.countRow}
                data-testid="admin-overview-branch-row"
              >
                <dt>{localizeSeededBranchName(item.branchName, locale)}</dt>
                <dd>
                  <span>{item.count}</span>
                </dd>
              </div>
            ))}
          </dl>
          {overview.claimsByBranch.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="admin-overview-branch-empty">
              {t('empty.noBranchAccumulation')}
            </p>
          ) : null}
        </article>
      </section>
    </div>
  );
}
