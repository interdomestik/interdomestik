'use client';

import { useHasHydrated } from '@/hooks/use-has-hydrated';
import { Link, usePathname } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { FileText, Grid2X2, House, LifeBuoy } from 'lucide-react';
import styles from './public-mobile-nav.module.css';

const DESTINATIONS = [
  { href: '/', label: 'home', icon: House },
  { href: '/services', label: 'services', icon: Grid2X2 },
  { href: '/pricing', label: 'plans', icon: FileText },
  { href: '/help-now', label: 'report', icon: LifeBuoy },
] as const;

type Labels = Readonly<Record<'label' | (typeof DESTINATIONS)[number]['label'], string>>;

export function PublicMobileNav({ labels }: Readonly<{ labels: Labels }>) {
  const pathname = usePathname();
  if (!DESTINATIONS.some(({ href }) => href === pathname)) return null;

  return <VisitorNavigation pathname={pathname} labels={labels} />;
}

function VisitorNavigation({ pathname, labels }: Readonly<{ pathname: string; labels: Labels }>) {
  const hydrated = useHasHydrated();
  const { data: session, error, isPending, isRefetching } = authClient.useSession();
  if (!hydrated || isPending || isRefetching || error || session !== null) return null;

  return (
    <nav aria-label={labels.label} className={styles.bar} data-testid="public-mobile-nav">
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
          <span>{labels[label]}</span>
        </Link>
      ))}
    </nav>
  );
}
