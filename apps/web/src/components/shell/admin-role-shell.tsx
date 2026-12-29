'use client';

import {
  PERSISTED_ADMIN_CONTEXT_PARAMS,
  withAdminContext,
} from '@/components/admin/admin-sidebar-context';
import {
  useAdminSidebarNavigation,
  type AdminSidebarUser,
} from '@/components/admin/admin-sidebar-navigation';
import {
  assignedBranchHome,
  BRANCH_HOME_LANDINGS,
  BRANCH_HOME_ORIGIN,
  fromBranchHome,
} from '@/components/admin/branch-home-links';
import { BranchHomeReturnContext } from '@/components/admin/branch-home-return';
import { PortalSurfaceIndicator } from '@/components/dashboard/portal-surface-indicator';
import { resolveUserNavLinks } from '@/components/dashboard/user-nav-links';
import {
  retainAuditLogQuery,
  retainAuditPaymentQuery,
} from '@/features/admin/audit-log/components/audit-log-query';
import { retainQueryKeys, type LocaleQueryRetention } from '@/lib/locale-switch-href';
import { Link, usePathname } from '@/i18n/routing';
import { ROLES } from '@interdomestik/shared-auth';
import { ArrowLeft, ChartColumn, Euro, FolderOpen, House, Inbox } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRef, type ReactNode } from 'react';
import overviewStyles from './admin-overview-workspace.module.css';
import type { FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';
import { arrangeOfficeMenu, mergePeople, type OfficePlace } from './office-menu';
import styles from './role-workspace.module.css';
import { useChromeYieldHold } from './use-chrome-yield-hold';

const OVERVIEW = '/admin/overview';
const RETAINED = [...PERSISTED_ADMIN_CONTEXT_PARAMS];

function adminLocaleRetention(pathname: string, isBranchManager: boolean): LocaleQueryRetention {
  const keys = isBranchManager ? [...RETAINED, BRANCH_HOME_ORIGIN] : RETAINED;
  if (pathname === '/admin/audit-log') return retainAuditLogQuery;
  if (pathname === '/admin/leads') {
    return query => retainAuditPaymentQuery(query) ?? retainQueryKeys(query, keys);
  }
  return keys;
}

/** Only places and words: `useAdminSidebarNavigation` holds what the person is admitted to. */
function useAdminMenu(
  user: AdminSidebarUser,
  branchHome: string | undefined,
  pathname: string
): Pick<FrameMenu, 'name' | 'main' | 'more'> {
  const t = useTranslations('nav.office');
  const tNav = useTranslations('nav');
  const tDock = useTranslations('dashboard.member_assistance.bottomNav');
  const tShell = useTranslations('dashboard.shell.portal');
  const tBranches = useTranslations('admin.branches');
  const admitted = mergePeople(useAdminSidebarNavigation(user));
  const people = { path: '/admin/users', title: t('people') };
  const cases = { path: '/admin/claims', title: tDock('cases'), icon: FolderOpen };
  const sponsors = { path: '/admin/sponsors' };
  const reports = [
    { path: '/admin/crm', icon: ChartColumn },
    { path: '/admin/analytics', icon: ChartColumn },
  ];

  if (user.role === ROLES.branch_manager) {
    const home: readonly OfficePlace[] = branchHome
      ? [{ path: branchHome, title: t('myBranch'), icon: House }]
      : [];
    const panel: readonly OfficePlace[] = branchHome
      ? [{ path: branchHome, title: t('overview') }]
      : [];
    const entries = admitted.map(item =>
      pathname === branchHome && BRANCH_HOME_LANDINGS.has(item.href.split('?')[0])
        ? { ...item, href: fromBranchHome(item.href) }
        : item
    );
    return {
      name: t('myBranch'),
      ...arrangeOfficeMenu(
        entries,
        [...home, cases, { path: '/admin/leads', title: t('payments'), icon: Euro }, sponsors],
        [{ places: [...reports, people, ...panel] }]
      ),
    };
  }

  return {
    name: tShell('admin'),
    ...arrangeOfficeMenu(
      admitted,
      [{ path: OVERVIEW, title: t('overview'), icon: House }, cases, people, sponsors],
      [
        {
          label: t('operations'),
          places: [
            { path: '/admin/leads', icon: Euro },
            { path: '/admin/branches', title: tBranches('listTitle') },
            { path: '/admin/failed-deliveries', icon: Inbox },
          ],
        },
        { label: t('reports'), places: reports },
        {
          label: t('administration'),
          places: [
            { path: '/admin/audit-log' },
            { path: '/admin/settings', title: tNav('settings') },
          ],
        },
      ]
    ),
  };
}

/** Presentation adapter: the server layout and the menu's source retain all admission decisions. */
export function AdminRoleShell({
  children,
  user,
  tenantSelector,
}: Readonly<{
  children: ReactNode;
  user: AdminSidebarUser;
  tenantSelector: ReactNode;
}>): ReactNode {
  const t = useTranslations('admin.sidebar');
  const tOffice = useTranslations('nav.office');
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const isBranchManager = user.role === ROLES.branch_manager;
  const branchHome = isBranchManager ? assignedBranchHome(user.branchId) : undefined;
  const entries = useAdminMenu(user, branchHome, pathname);
  const branchReturn = searchParams.get(BRANCH_HOME_ORIGIN) === '1' ? branchHome : undefined;
  const caseReturn = /^\/admin\/claims\/[^/]+$/.test(pathname) ? branchReturn : undefined;
  const landingReturn = BRANCH_HOME_LANDINGS.has(pathname) ? branchReturn : undefined;
  const workspace = useRef<HTMLDivElement>(null);
  useChromeYieldHold(workspace);
  const menu: FrameMenu = {
    audience: 'admin',
    density: 'work',
    label: tOffice('menu'),
    ...entries,
    homeHref: entries.main[0]?.href ?? withAdminContext(OVERVIEW, searchParams),
    profileHref: resolveUserNavLinks(user.role, true).profileHref,
    retainedLocaleQueryKeys: adminLocaleRetention(pathname, isBranchManager),
  };

  return (
    <div ref={workspace} className={styles.workspace}>
      <FrameShell
        menu={menu}
        user={user}
        context={
          isBranchManager ? (
            <p>{tOffice('myBranch')}</p>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p>{t('title')}</p>
              <PortalSurfaceIndicator role={user.role} className="min-w-0 max-w-full flex-wrap" />
            </div>
          )
        }
        tools={tenantSelector}
      >
        <div className={`${styles.content} ${overviewStyles.workspaceScope}`}>
          {landingReturn && (
            <Link
              href={landingReturn}
              className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline underline-offset-4"
              data-testid="branch-home-return"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {tOffice('myBranch')}
            </Link>
          )}
          <BranchHomeReturnContext.Provider value={caseReturn}>
            {children}
          </BranchHomeReturnContext.Provider>
        </div>
      </FrameShell>
    </div>
  );
}
