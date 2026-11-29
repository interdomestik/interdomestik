'use client';

import { SidebarBrandLink } from '@/components/dashboard/sidebar-brand';
import { ShellNavigation } from '@/components/shell/shell-navigation';
import { usePathname } from '@/i18n/routing';
import { Sidebar, SidebarContent, SidebarFooter, SidebarRail } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { AdminSidebarAccount } from './admin-sidebar-account';
import { withAdminContext } from './admin-sidebar-context';
import { useAdminSidebarNavigation, type AdminSidebarUser } from './admin-sidebar-navigation';

export function AdminSidebarBrand() {
  const t = useTranslations('nav');
  const searchParams = useSearchParams();
  return (
    <SidebarBrandLink
      href={withAdminContext('/admin/overview', searchParams)}
      label={t('adminSection')}
    />
  );
}

export function AdminSidebar({
  className,
  user,
}: Readonly<{ className?: string; user: AdminSidebarUser }>) {
  const tNav = useTranslations('nav');
  const pathname = usePathname();
  const items = useAdminSidebarNavigation(user);
  return (
    <Sidebar data-testid="admin-sidebar" collapsible="icon" className={className}>
      <AdminSidebarBrand />
      <SidebarContent className="px-3 py-4 group-data-[state=collapsed]:px-0">
        <ShellNavigation
          label={tNav('menu')}
          pathname={pathname}
          groups={[{ id: 'admin', items }]}
        />
      </SidebarContent>
      <SidebarFooter className="p-3 border-t border-white/10">
        <AdminSidebarAccount user={user} />
      </SidebarFooter>
      <SidebarRail title={tNav('toggleSidebar')} aria-label={tNav('toggleSidebar')} />
    </Sidebar>
  );
}
