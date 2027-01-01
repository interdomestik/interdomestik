'use client';

import { buildStaffNavigation } from '@/components/staff/staff-navigation';
import { FolderOpen, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { useDashboardShellSlots } from './dashboard-shell-slots';
import type { FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';
import { arrangeOfficeMenu, officeAccount } from './office-menu';
import styles from './role-workspace.module.css';
import type { StaffShellUser } from './staff-shell-user.server';
import { useChromeYieldHold } from './use-chrome-yield-hold';

const HOME = '/staff/claims';

export function StaffRoleShell({
  children,
  user,
  adminAccess,
}: Readonly<{ children: ReactNode; user: StaffShellUser; adminAccess: boolean }>): ReactNode {
  const tNav = useTranslations('nav');
  const t = useTranslations('nav.office');
  const tDock = useTranslations('dashboard.member_assistance.bottomNav');
  const tShell = useTranslations('dashboard.shell.portal');
  const tRoles = useTranslations('common.roles');
  const tClaims = useTranslations('agent-claims.claims');
  const workspace = useRef<HTMLDivElement>(null);
  useChromeYieldHold(workspace);
  const slots = useDashboardShellSlots(user, 'staff');
  const admitted = [
    // The one source of which destinations this role has.
    ...buildStaffNavigation({
      role: user.role,
      memberImport: user.memberImportEntry,
      tNav,
      tClaims,
    }),
    { title: tNav('settings'), href: '/staff/settings', icon: Settings },
  ];
  const entries = arrangeOfficeMenu(
    admitted,
    [
      { path: HOME, title: tDock('cases'), icon: FolderOpen },
      { path: '/staff/support-handoffs', title: t('handoffs') },
      { path: '/staff/sponsors' },
      { path: '/staff/crm', title: t('reports') },
    ],
    [{ places: [{ path: '/staff/import' }, { path: '/staff/settings' }] }]
  );
  const menu: FrameMenu = {
    audience: 'staff',
    density: 'work',
    name: user.role === 'branch_manager' ? tRoles('branch_manager') : tShell('staff'),
    label: t('menu'),
    homeHref: HOME,
    ...entries,
    ...officeAccount(user.role, adminAccess, entries),
  };

  return (
    <div ref={workspace} className={styles.workspace}>
      <FrameShell {...slots} menu={menu} user={user}>
        <div className={styles.content}>{children}</div>
      </FrameShell>
    </div>
  );
}
