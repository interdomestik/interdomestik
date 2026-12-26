'use client';

import { resolveUserNavLinks } from '@/components/dashboard/user-nav-links';
import { buildStaffNavigation } from '@/components/staff/staff-navigation';
import { FolderOpen, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import type { ClientShellUser } from './client-shell-user';
import { useDashboardShellSlots } from './dashboard-shell-slots';
import type { FrameMenu } from './frame-menu';
import { FrameShell } from './frame-shell';
import { arrangeOfficeMenu } from './office-menu';
import styles from './role-workspace.module.css';
import { useChromeYieldHold } from './use-chrome-yield-hold';

const HOME = '/staff/claims';

export function StaffRoleShell({
  children,
  user,
  adminAccess,
}: Readonly<{ children: ReactNode; user: ClientShellUser; adminAccess: boolean }>): ReactNode {
  const tNav = useTranslations('nav');
  const t = useTranslations('nav.office');
  const tDock = useTranslations('dashboard.member_assistance.bottomNav');
  const tShell = useTranslations('dashboard.shell.portal');
  const tClaims = useTranslations('agent-claims.claims');
  const workspace = useRef<HTMLDivElement>(null);
  useChromeYieldHold(workspace);
  const slots = useDashboardShellSlots(user, 'staff');
  const admitted = [
    // The one source of which destinations this role has.
    ...buildStaffNavigation({ role: user.role, tNav, tClaims }),
    { title: tNav('settings'), href: '/staff/settings', icon: Settings },
  ];
  const menu: FrameMenu = {
    audience: 'staff',
    density: 'work',
    name: tShell('staff'),
    label: t('menu'),
    homeHref: HOME,
    ...arrangeOfficeMenu(
      admitted,
      [
        { path: HOME, title: tDock('cases'), icon: FolderOpen },
        { path: '/staff/support-handoffs', title: t('handoffs') },
        { path: '/staff/sponsors' },
        { path: '/staff/crm', title: t('reports') },
      ],
      [{ places: [{ path: '/staff/settings' }] }]
    ),
    profileHref: resolveUserNavLinks(user.role, adminAccess).profileHref,
    adminHref: adminAccess ? '/admin/overview' : undefined,
  };

  return (
    <div ref={workspace} className={styles.workspace}>
      <FrameShell {...slots} menu={menu} user={user}>
        <div className={styles.content}>{children}</div>
      </FrameShell>
    </div>
  );
}
