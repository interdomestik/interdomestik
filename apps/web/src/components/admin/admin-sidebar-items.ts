import { ROLES } from '@interdomestik/shared-auth';
import {
  canAccessAdminUsers,
  canAccessAuditLog,
  canManagePlatformSettings,
  type AdminNavigationCapabilities,
} from '@/features/admin/access/admin-capabilities';
import {
  Banknote,
  BarChart,
  Briefcase,
  Building2,
  ClipboardCheck,
  FileText,
  GitBranch,
  Home,
  LayoutDashboard,
  MailWarning,
  PieChart,
  ScrollText,
  Settings,
  Shield,
  Users,
} from 'lucide-react';

import { assignedBranchHome } from './branch-home-links';

type SidebarItem = {
  title: string;
  href: string;
  icon: typeof Shield;
  hidden?: boolean;
  peopleKey?: string;
};

export function adminSidebarItems(
  role: string,
  branchId: string | null | undefined,
  capabilities: AdminNavigationCapabilities
): SidebarItem[] {
  const branchHome = assignedBranchHome(branchId);
  return [
    {
      title: 'dashboard',
      href: '/admin/overview',
      icon: LayoutDashboard,
      hidden: role === ROLES.branch_manager,
    },
    {
      title: 'branches',
      href: '/admin/branches',
      icon: GitBranch,
      hidden: !([ROLES.super_admin, ROLES.tenant_admin, ROLES.admin] as string[]).includes(role),
    },
    {
      title: 'branchDashboard',
      href: branchHome ?? '',
      icon: Home,
      hidden: role !== ROLES.branch_manager || !branchHome,
    },
    {
      title: 'claims',
      href: '/admin/claims',
      icon: FileText,
    },
    {
      title: 'leads',
      href: '/admin/leads',
      icon: Banknote,
    },
    {
      title: 'sponsors',
      href: '/admin/sponsors',
      icon: Building2,
      hidden:
        !([ROLES.super_admin, ROLES.tenant_admin, ROLES.admin] as string[]).includes(role) &&
        !(role === ROLES.branch_manager && branchId),
    },
    {
      title: 'crm',
      href: '/admin/crm',
      icon: BarChart,
      hidden:
        !([ROLES.super_admin, ROLES.tenant_admin, ROLES.admin] as string[]).includes(role) &&
        !(role === ROLES.branch_manager && branchId),
    },
    {
      title: 'members',
      href: '/admin/users',
      icon: Users,
      peopleKey: 'members',
      hidden: !capabilities.canAccessUsers,
    },
    {
      title: 'agents',
      href: '/admin/users?role=agent',
      icon: Briefcase,
      peopleKey: 'agents',
      hidden: !capabilities.canAccessUsers,
    },
    {
      title: 'staff',
      href: '/admin/users?role=admin,staff',
      icon: Shield,
      peopleKey: 'staff',
      hidden: !capabilities.canAccessUsers,
    },
    {
      title: 'memberImportReview',
      href: '/admin/import/review',
      icon: ClipboardCheck,
      hidden: role !== ROLES.tenant_admin || !capabilities.canReviewMemberImports,
    },
    {
      title: 'analytics',
      href: '/admin/analytics',
      icon: PieChart,
      hidden: !capabilities.canReadAnalytics,
    },
    {
      title: 'failedDeliveries',
      href: '/admin/failed-deliveries',
      icon: MailWarning,
      hidden: !canAccessAdminUsers(role),
    },
    {
      title: 'auditLog',
      href: '/admin/audit-log',
      icon: ScrollText,
      hidden: !canAccessAuditLog(role),
    },
    {
      title: 'settings',
      href: '/admin/settings',
      icon: Settings,
      peopleKey: undefined,
      hidden: !canManagePlatformSettings(role),
    },
  ].filter(item => !item.hidden);
}
