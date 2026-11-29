import { canAccessAdmin } from '@/actions/admin-access';
import type { ShellNavigationItem } from '@/components/shell/shell-navigation';
import { authClient } from '@/lib/auth-client';
import { isAdmin } from '@/lib/roles.core';
import {
  Briefcase,
  DollarSign,
  FilePlus,
  FileText,
  FolderOpen,
  Home,
  LifeBuoy,
  LayoutDashboard,
  LayoutTemplate,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

type Translator = (key: string) => string;
type DashboardNavigationItem = ShellNavigationItem & { mobileOrder?: number };

export type DashboardNavigationModel = {
  items: DashboardNavigationItem[];
  memberItems: DashboardNavigationItem[];
  agentItems: DashboardNavigationItem[];
  adminItems: DashboardNavigationItem[];
  role?: string;
};

export function buildDashboardNavigationModel(params: {
  t: Translator;
  role?: string;
  agentTier?: string;
  adminAccess?: boolean;
}): DashboardNavigationModel {
  const { t, role, agentTier = 'standard', adminAccess = false } = params;
  const isAgent = role === 'agent';

  const memberItems: DashboardNavigationItem[] = isAgent
    ? []
    : [
        {
          title: t('overview'),
          href: '/member',
          icon: LayoutDashboard,
          exact: true,
          shortTitle: t('home'),
          mobileOrder: 0,
        },
        {
          title: t('claims'),
          shortTitle: t('short.cases'),
          href: '/member/claims',
          icon: FileText,
          mobileOrder: 1,
        },
        {
          title: t('documents'),
          href: '/member/documents',
          icon: FolderOpen,
          mobileOrder: 3,
        },
        {
          title: t('help'),
          href: '/member/help',
          icon: LifeBuoy,
          mobileOrder: 2,
        },
        {
          title: t('membershipSection'),
          href: '/member/membership',
          icon: ShieldCheck,
        },
        {
          title: t('newClaim'),
          href: '/member/claims/new',
          icon: FilePlus,
        },
        {
          title: t('settings'),
          href: '/member/settings',
          icon: Settings,
        },
      ];

  // 2. Agent Sales Items (Only for agents)
  const agentItems: DashboardNavigationItem[] = [];
  if (isAgent) {
    agentItems.push(
      { title: t('agentHub'), shortTitle: t('short.hub'), href: '/agent', icon: Home },
      { title: t('members'), shortTitle: t('short.members'), href: '/agent/members', icon: Users },
      {
        title: t('trackClaims'),
        shortTitle: t('short.cases'),
        href: '/agent/claims',
        icon: FileText,
      }
    );

    // Tier Gating: Leads only for Pro/Office
    if (['pro', 'office'].includes(agentTier)) {
      agentItems.push({ title: t('agentLeads'), href: '/agent/leads', icon: Users });
    }

    agentItems.push(
      { title: t('clients'), href: '/agent/clients', icon: Briefcase },
      { title: t('agentCommissions'), href: '/agent/commissions', icon: DollarSign }
    );

    // Sponsor management is available to office agents.
    if (agentTier === 'office') {
      agentItems.push({ title: t('sponsors'), href: '/agent/sponsors', icon: Briefcase });
    }
  }

  const adminItems: DashboardNavigationItem[] = [];
  if (isAdmin(role) || adminAccess) {
    adminItems.push({
      title: t('adminDashboard'),
      href: '/admin/overview',
      icon: LayoutTemplate,
    });
  }

  const items = [...memberItems, ...agentItems, ...adminItems];

  return { items, memberItems, agentItems, adminItems, role };
}

export function useDashboardNavigation(agentTier: string = 'standard') {
  const t = useTranslations('nav');
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const [adminAccess, setAdminAccess] = useState(false);

  useEffect(() => {
    if (!role) return;
    if (isAdmin(role)) {
      setAdminAccess(true);
      return;
    }

    let cancelled = false;
    canAccessAdmin()
      .then(ok => {
        if (!cancelled) setAdminAccess(ok);
      })
      .catch(() => {
        // Ignore
      });

    return () => {
      cancelled = true;
    };
  }, [role]);

  return buildDashboardNavigationModel({ t, role, agentTier, adminAccess });
}
