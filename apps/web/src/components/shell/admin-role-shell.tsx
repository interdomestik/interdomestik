'use client';

import {
  PERSISTED_ADMIN_CONTEXT_PARAMS,
  withAdminContext,
} from '@/components/admin/admin-sidebar-context';
import {
  useAdminSidebarNavigation,
  type AdminSidebarUser,
} from '@/components/admin/admin-sidebar-navigation';
import { PortalSurfaceIndicator } from '@/components/dashboard/portal-surface-indicator';
import { resolveUserNavLinks } from '@/components/dashboard/user-nav-links';
import { ROLES } from '@interdomestik/shared-auth';
import { ChartColumn, Euro, FolderOpen, House, Inbox } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useRef, type ReactNode } from 'react';
import overviewStyles from './admin-overview-workspace.module.css';
import type { FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';
import { arrangeOfficeMenu, mergePeople } from './office-menu';
import styles from './role-workspace.module.css';
import { useChromeYieldHold } from './use-chrome-yield-hold';

const OVERVIEW = '/admin/overview';
const RETAINED = [...PERSISTED_ADMIN_CONTEXT_PARAMS];

/** Only places and words: `useAdminSidebarNavigation` holds what the person is admitted to. */
function useAdminMenu(user: AdminSidebarUser): Pick<FrameMenu, 'name' | 'main' | 'more'> {
  const t = useTranslations('nav.office');
  const tNav = useTranslations('nav');
  const tDock = useTranslations('dashboard.member_assistance.bottomNav');
  const tShell = useTranslations('dashboard.shell.portal');
  const tBranches = useTranslations('admin.branches');
  const name = tShell('admin');
  const admitted = mergePeople(useAdminSidebarNavigation(user));
  const people = { path: '/admin/users', title: t('people') };
  const cases = { path: '/admin/claims', title: tDock('cases'), icon: FolderOpen };
  const sponsors = { path: '/admin/sponsors' };
  const reports = [
    { path: '/admin/crm', icon: ChartColumn },
    { path: '/admin/analytics', icon: ChartColumn },
  ];

  if (user.role === ROLES.branch_manager) {
    return {
      name,
      ...arrangeOfficeMenu(
        admitted,
        [
          { path: `/admin/branches/${user.branchId?.trim()}`, title: t('myBranch'), icon: House },
          cases,
          { path: '/admin/leads', title: t('payments'), icon: Euro },
          sponsors,
        ],
        [{ places: [...reports, people, { path: OVERVIEW }] }]
      ),
    };
  }

  return {
    name,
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
  const entries = useAdminMenu(user);
  const workspace = useRef<HTMLDivElement>(null);
  useChromeYieldHold(workspace);
  const menu: FrameMenu = {
    audience: 'admin',
    density: 'work',
    label: tOffice('menu'),
    ...entries,
    homeHref: entries.main[0]?.href ?? withAdminContext(OVERVIEW, searchParams),
    profileHref: resolveUserNavLinks(user.role, true).profileHref,
    retainedLocaleQueryKeys: RETAINED,
  };

  return (
    <div ref={workspace} className={styles.workspace}>
      <FrameShell
        menu={menu}
        user={user}
        context={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {/* A label, not a heading: the page owns the one h1. */}
            <p>{t('title')}</p>
            <PortalSurfaceIndicator role={user.role} className="min-w-0 max-w-full flex-wrap" />
          </div>
        }
        tools={tenantSelector}
      >
        <div className={`${styles.content} ${overviewStyles.workspaceScope}`}>{children}</div>
      </FrameShell>
    </div>
  );
}
