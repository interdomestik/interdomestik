import { Link } from '@/i18n/routing';
import { SidebarHeader } from '@interdomestik/ui';
import { Shield } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function SidebarBrandLink({ href, label }: Readonly<{ href: string; label: string }>) {
  const t = useTranslations('common');
  const name = t('companyName');

  return (
    <SidebarHeader className="min-h-14 justify-center border-b border-sidebar-border px-3 py-1 [@media(any-pointer:coarse)]:group-data-[state=collapsed]:px-2">
      <Link
        href={href}
        aria-label={`${name}, ${label}`}
        className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg px-2 group-data-[state=collapsed]:justify-center group-data-[state=collapsed]:px-0 [@media(any-pointer:coarse)]:min-w-11"
      >
        <div className="flex size-8 shrink-0 items-center justify-center rounded-[0.625rem] bg-primary text-primary-foreground">
          <Shield aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.75} />
        </div>
        <div className="grid min-w-0 gap-0.5 group-data-[state=collapsed]:hidden">
          <span className="truncate text-base font-semibold leading-5 text-foreground">{name}</span>
          <span className="truncate text-xs leading-4 text-muted-foreground dark:text-muted-300">
            {label}
          </span>
        </div>
      </Link>
    </SidebarHeader>
  );
}

interface SidebarBrandProps {
  role?: string;
}

export function SidebarBrand({ role }: SidebarBrandProps) {
  const t = useTranslations('nav');
  const homeHref =
    role === 'admin' || role === 'super_admin' || role === 'tenant_admin'
      ? '/admin'
      : role === 'agent'
        ? '/agent'
        : '/member';

  return (
    <SidebarBrandLink
      href={homeHref}
      label={t(role === 'agent' ? 'agentPortal' : 'memberPortal')}
    />
  );
}
