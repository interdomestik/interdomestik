import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { resolveStaffSupportSessionBranch } from '@/lib/support-handoffs/staff-session';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { and, eq, user } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { getStaffSupportHandoffQueue } from '@interdomestik/domain-claims/support-handoffs/queue';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { readSupportHandoffFilters } from './support-handoff-filters';
import { SupportHandoffFilterForm } from './support-handoff-filter-form';
import { SupportHandoffQueue } from './support-handoff-queue';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import styles from './support-handoffs-workspace.module.css';

export { generateMetadata, generateViewport } from '@/app/_segment-exports';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function getAssignableStaff(args: { branchId: string | null; authority: TenantAuthority }) {
  const { tenantId } = readTenantAuthority(args.authority);
  return withTenantAuthority(args.authority, tx =>
    tx.query.user.findMany({
      where: withTenant(
        tenantId,
        user.tenantId,
        args.branchId
          ? and(eq(user.role, 'staff'), eq(user.branchId, args.branchId))
          : eq(user.role, 'staff')
      ),
      columns: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    })
  );
}

export default async function StaffSupportHandoffsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, tClaims] = await Promise.all([
    getTranslations('agent-claims.claims.support_handoffs'),
    getTranslations('agent-claims.claims'),
  ]);

  const session = requireSessionOrRedirect(
    await getSessionSafe('StaffSupportHandoffsPage'),
    locale
  );
  // A session without a tenant is not a staff support session: answer notFound before the
  // producer, which throws MissingTenantError for it.
  const authorized = session.user?.tenantId ? await authorizeSessionTenant() : null;
  if (!authorized) {
    return notFound();
  }
  const staffSession = await resolveStaffSupportSessionBranch(session, authorized.authority);
  if (!staffSession) {
    return notFound();
  }

  const filters = readSupportHandoffFilters(await searchParams, staffSession.user.role);
  const queue = await getStaffSupportHandoffQueue({
    assignment: filters.assigned,
    attention: filters.attention,
    branchId: staffSession.user.branchId,
    claimLink: filters.claim,
    limit: 30,
    search: filters.search,
    staffId: staffSession.user.id,
    status: filters.status,
    authority: authorized.authority,
    urgency: filters.urgency,
    viewerRole: staffSession.user.role,
  });
  const hasAcceptedHandoffs = queue.some(handoff => handoff.status === 'accepted');
  const staffOptions =
    staffSession.user.role === 'staff' && hasAcceptedHandoffs
      ? await getAssignableStaff({
          branchId: staffSession.user.branchId,
          authority: authorized.authority,
        })
      : [];

  return (
    <div className="space-y-4 md:space-y-6" data-testid="staff-page-ready">
      <header className={styles.heading}>
        <h1 className="text-3xl font-bold tracking-tight" data-testid="page-title">
          {t('title')}
        </h1>
        <p className="text-muted-foreground">{t('subtitle')}</p>
        {staffSession.user.role === 'branch_manager' ? (
          <p
            className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"
            data-testid="staff-support-handoffs-readonly-notice"
          >
            {t('branch_manager_readonly')}
          </p>
        ) : null}
      </header>

      <SupportHandoffFilterForm
        filters={filters}
        filtersLabel={tClaims('staff_queue.filters_label')}
        locale={locale}
        role={staffSession.user.role}
        t={t}
      />
      <SupportHandoffQueue
        attention={filters.attention}
        locale={locale}
        queue={queue}
        staffOptions={staffOptions}
        t={t}
        viewer={staffSession.user}
      />
    </div>
  );
}
