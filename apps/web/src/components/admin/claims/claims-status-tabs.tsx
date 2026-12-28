'use client';

import Link from 'next/link';

import { isPrimaryNavigationClick } from '@/lib/primary-navigation-click';

import styles from '@/components/office/claims-filters.module.css';

type ClaimsStatusTabsProps = Readonly<{
  label: string;
  tabs: readonly Readonly<{ value: string; label: string; href: string }>[];
  current: string;
  isPending: boolean;
  onSelect: (value: string) => void;
}>;

/** The status tabs: real links, so another browser tab works; the current one is inert. */
export function ClaimsStatusTabs({
  label,
  tabs,
  current,
  isPending,
  onSelect,
}: ClaimsStatusTabsProps) {
  return (
    <nav aria-label={label} className={styles.tabs}>
      {tabs.map(tab => (
        <Link
          key={tab.value}
          href={tab.href}
          scroll={false}
          prefetch={false}
          className={styles.tab}
          data-testid={`claims-tab-${tab.value}`} // Canonical: claims-tab-{status}
          aria-current={tab.value === current ? 'true' : undefined}
          aria-disabled={isPending || undefined}
          onClick={event => {
            if (!isPrimaryNavigationClick(event)) return;
            event.preventDefault();
            if (!isPending && tab.value !== current) onSelect(tab.value);
          }}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
