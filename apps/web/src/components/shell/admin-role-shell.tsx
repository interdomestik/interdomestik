'use client';

import { AdminSidebarBrand } from '@/components/admin/admin-sidebar';
import { AdminSidebarAccount } from '@/components/admin/admin-sidebar-account';
import {
  useAdminSidebarNavigation,
  type AdminSidebarUser,
} from '@/components/admin/admin-sidebar-navigation';
import { usePathname } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { RoleShell } from './role-shell';
import styles from './role-workspace.module.css';
import { getActiveShellNavigationItem } from './shell-navigation';
import { useChromeYieldHold } from './use-chrome-yield-hold';

/** Presentation adapter: the server layout and existing sidebar retain all admission decisions. */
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
  const tNav = useTranslations('nav');
  const tCommon = useTranslations('common');
  const pathname = usePathname();
  const items = useAdminSidebarNavigation(user);
  const section = getActiveShellNavigationItem(items, pathname);
  const workspace = useRef<HTMLDivElement>(null);
  useChromeYieldHold(workspace);

  return (
    <div ref={workspace} className={styles.workspace}>
      <RoleShell
        mobileNavigation="drawer"
        sidebarTestId="admin-sidebar"
        items={items}
        pathname={pathname}
        brand={<AdminSidebarBrand />}
        labels={{
          navigation: t('title'),
          more: tNav('menu'),
          close: tCommon('cancel'),
          menu: tNav('menu'),
          toggleSidebar: tNav('toggleSidebar'),
        }}
        context={<h1 className="truncate text-sm font-medium">{section?.title ?? t('title')}</h1>}
        tools={tenantSelector}
        account={<AdminSidebarAccount user={user} />}
        sidebarAccount={<AdminSidebarAccount user={user} />}
      >
        <div className={styles.content}>{children}</div>
      </RoleShell>
    </div>
  );
}
