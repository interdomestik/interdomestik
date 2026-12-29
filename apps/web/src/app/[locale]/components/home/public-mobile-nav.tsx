'use client';

import { useHasHydrated } from '@/hooks/use-has-hydrated';
import { Link, usePathname } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { FileText, Grid2X2, House, LifeBuoy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import styles from './public-mobile-nav.module.css';

const DESTINATIONS = [
  { href: '/', label: 'publicHome.bottomNav.home', icon: House },
  { href: '/services', label: 'services', icon: Grid2X2 },
  { href: '/pricing', label: 'publicHome.bottomNav.plans', icon: FileText },
  { href: '/help-now', label: 'publicHome.bottomNav.report', icon: LifeBuoy },
] as const;

export function PublicMobileNav() {
  const pathname = usePathname();
  if (!DESTINATIONS.some(({ href }) => href === pathname)) return null;

  return <VisitorNavigation pathname={pathname} />;
}

function VisitorNavigation({ pathname }: Readonly<{ pathname: string }>) {
  const hydrated = useHasHydrated();
  const { data: session, error, isPending, isRefetching } = authClient.useSession();
  const t = useTranslations('nav');
  if (!hydrated || isPending || isRefetching || error || session !== null) return null;

  return (
    <nav
      aria-label={t('publicHome.bottomNav.label')}
      className={styles.bar}
      data-testid="public-mobile-nav"
    >
      {DESTINATIONS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-current={pathname === href ? 'page' : undefined}
        >
          <span className={styles.icon}>
            <Icon size={20} aria-hidden="true" />
          </span>
          <span>{t(label)}</span>
        </Link>
      ))}
    </nav>
  );
}
