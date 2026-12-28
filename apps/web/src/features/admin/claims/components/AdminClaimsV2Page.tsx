import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminUsersReadRecovery } from '@/components/admin/admin-users-read-recovery';
import { AdminClaimsFilters } from '@/components/admin/claims/claims-filters';
import { OUTLINED_LINK } from '@/components/dashboard/member-portal-link-styles';
import { GlassCard } from '@/components/ui/glass-card';
import { auth } from '@/lib/auth';
import { getLocale, getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { parseAdminDiasporaOriginFilter } from '../lib/diaspora-origin-filter';
import { canViewAdminClaims, getAdminClaimsV2, resolveClaimsVisibility } from '../server';
import type { LifecycleStage } from '../types';
import { ClaimsLifecycleTabs } from './ClaimsLifecycleTabs';
import { ClaimsOperationalList } from './ClaimsOperationalList';
import OpsCenterPage from './ops/OpsCenterPage';

const CLAIMS_HEADING_ID = 'admin-claims-heading';
const PAGINATION_STATUS_ID = 'admin-claims-pagination-status';

type ClaimsSearchParams = Record<string, string | string[] | undefined>;

interface AdminClaimsV2PageProps {
  searchParams: Promise<ClaimsSearchParams>;
}

// Helper to safe-read params as string
function sp(params: ClaimsSearchParams, key: string): string | undefined {
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

function pageHref(params: ClaimsSearchParams, page: number): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === 'page' || value === undefined) continue;
    for (const entry of Array.isArray(value) ? value : [value]) query.append(key, entry);
  }
  if (page > 1) query.set('page', String(page));
  return `?${query.toString()}`;
}

export default async function AdminClaimsV2Page({ searchParams }: AdminClaimsV2PageProps) {
  const t = await getTranslations('admin.claims_page');

  const session = await auth.api.getSession({ headers: await headers() });
  const context = await resolveClaimsVisibility(session);
  if (!context || !canViewAdminClaims(context)) notFound();

  const params = await searchParams;

  // ✅ Default to list; ops must be explicit
  const view = sp(params, 'view') ?? 'list';
  if (view === 'ops') {
    return <OpsCenterPage searchParams={searchParams} />;
  }

  // List View (Default)
  const page = Number(sp(params, 'page') ?? '1');
  const lifecycleStage = sp(params, 'lifecycle') as LifecycleStage | undefined;
  const search = sp(params, 'search');
  const status = sp(params, 'status');
  const assigned = sp(params, 'assigned');
  const diasporaOrigin = parseAdminDiasporaOriginFilter(sp(params, 'diaspora'));

  const data = await getAdminClaimsV2(context, {
    page,
    lifecycleStage,
    search,
    status,
    assigned,
    diasporaOrigin,
  });

  const pagination = data.kind === 'ok' ? data.pagination : null;
  const lastPage = Math.max(1, pagination?.totalPages ?? 1);
  // An address beyond the end answers with the last page of the same filters.
  if (pagination && pagination.page > lastPage) {
    redirect(`/${await getLocale()}/admin/claims${pageHref(params, lastPage)}`);
  }
  const tCommon = await getTranslations('common');

  return (
    <div
      className="space-y-6 animate-in fade-in duration-500"
      data-testid="admin-claims-v2-ready"
      data-admin-claims-list=""
    >
      <AdminPageHeader
        title={t('title')}
        subtitle={t('description')}
        headingId={CLAIMS_HEADING_ID}
      />
      <GlassCard className="p-2 sm:p-6">
        <AdminUsersReadRecovery
          narrowPresentation
          message={data.kind === 'error' ? t('read_failed') : null}
          headingId={CLAIMS_HEADING_ID}
          regionTestId="admin-claims-read-region"
          recoveryTestId="admin-claims-read-recovery"
        >
          <AdminClaimsFilters />
          {/* Persistent so a pointer retry, which removes the shared recovery status, still
              announces the settled read; the count is the filtered total, not the loaded rows. */}
          <output aria-live="polite" data-testid="admin-claims-read-result" className="sr-only">
            {data.kind === 'ok' ? t('read_result', { count: data.pagination.totalCount }) : ''}
          </output>
          {data.kind === 'ok' && (
            <>
              <ClaimsLifecycleTabs stats={data.stats} currentStage={lifecycleStage} />
              <ClaimsOperationalList claims={data.rows} />
              {pagination && pagination.totalPages > 1 && (
                <nav
                  aria-labelledby={PAGINATION_STATUS_ID}
                  className="grid grid-cols-2 items-center gap-3 border-t border-white/5 pt-4 sm:flex sm:justify-between"
                >
                  {pagination.page > 1 ? (
                    <a
                      className={`${OUTLINED_LINK} justify-self-start`}
                      href={pageHref(params, pagination.page - 1)}
                    >
                      {tCommon('previous')}
                    </a>
                  ) : (
                    <span />
                  )}
                  <span
                    id={PAGINATION_STATUS_ID}
                    className="order-first col-span-2 text-center text-sm text-muted-foreground sm:order-none"
                  >
                    {t('pagination_info', {
                      page: pagination.page,
                      total: pagination.totalPages,
                      count: pagination.totalCount,
                    })}
                  </span>
                  {pagination.page < pagination.totalPages ? (
                    <a
                      className={`${OUTLINED_LINK} justify-self-end`}
                      href={pageHref(params, pagination.page + 1)}
                    >
                      {tCommon('next')}
                    </a>
                  ) : (
                    <span />
                  )}
                </nav>
              )}
            </>
          )}
        </AdminUsersReadRecovery>
      </GlassCard>
    </div>
  );
}
