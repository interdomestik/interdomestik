import type { ShellNavigationItem } from '@/components/shell/shell-navigation';
import { ROLES } from '@interdomestik/shared-auth';
import { BarChart3, Building2, FileInput, FileText, Inbox } from 'lucide-react';

/** The existing staff sidebar decisions, shared with the responsive shell adapter. */
export function buildStaffNavigation({
  role,
  memberImport = false,
  tNav,
  tClaims,
}: Readonly<{
  role?: string | null;
  /** Decided on the server: the import screen exists in this runtime. */
  memberImport?: boolean;
  tNav: (key: string) => string;
  tClaims: (key: string) => string;
}>): readonly ShellNavigationItem[] {
  const queueItems = [
    { title: tClaims('claims_queue'), href: '/staff/claims', icon: FileText },
    { title: tClaims('support_handoffs.nav'), href: '/staff/support-handoffs', icon: Inbox },
  ];
  if (role !== ROLES.staff) return queueItems;
  return [
    ...queueItems,
    { title: tNav('staffCrm'), href: '/staff/crm', icon: BarChart3 },
    { title: tNav('sponsors'), href: '/staff/sponsors', icon: Building2 },
    ...(memberImport
      ? [{ title: tNav('memberImport'), href: '/staff/import', icon: FileInput }]
      : []),
  ];
}
