import { OfficeNextAction } from '@/components/office/office-next-action';
import officeList from '@/components/ops/office-list.module.css';
import { Link } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { ArrowRight, ChevronDown, UserPlus, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import styles from './admin-home.module.css';
import cards from './admin-home-cards.module.css';

export function AdminHomePanel({
  icon: Icon,
  title,
  count,
  children,
  testId,
  open,
}: Readonly<{
  icon: LucideIcon;
  title: string;
  count: string | null;
  children: ReactNode;
  testId: string;
  open?: boolean;
}>) {
  return (
    <details className={`${officeList.panel} ${styles.panel}`} data-testid={testId} open={open}>
      <summary className={`${styles.target} ${styles.queue}`}>
        <Icon aria-hidden="true" />
        <span>{title}</span>
        {count !== null && (
          <>
            {' '}
            <strong className={styles.figure}>{count}</strong>
          </>
        )}
        <ChevronDown aria-hidden="true" className={styles.chevron} />
      </summary>
      <div className={styles.panelContent}>{children}</div>
    </details>
  );
}

export function AdminHomeHero({
  title,
  badge,
  href,
  label,
  message,
}: Readonly<{
  title: string;
  badge?: string;
  href: string;
  label: string;
  message?: string;
}>) {
  return (
    <div className={cards.hero}>
      <OfficeNextAction testId="admin-home-primary">
        {badge && (
          <p className={cards.badge}>
            <UserPlus aria-hidden="true" />
            <span>{badge}</span>
          </p>
        )}
        <div className={cards.heroTitle}>
          <h2 id="admin-home-action-title">{title}</h2>
          {badge && <CaseChecklistArt />}
        </div>
        {message && <p>{message}</p>}
        <Button asChild className={cards.heroButton}>
          <Link
            href={href}
            prefetch={false}
            aria-labelledby="admin-home-action-label admin-home-action-title"
          >
            <ArrowRight aria-hidden="true" />
            <span id="admin-home-action-label">{label}</span>
          </Link>
        </Button>
      </OfficeNextAction>
    </div>
  );
}

function CaseChecklistArt() {
  return (
    <svg viewBox="0 0 120 86" aria-hidden="true" focusable="false" className={cards.art}>
      <circle cx="85" cy="26" r="22" fill="hsl(var(--warning-soft))" />
      <ellipse cx="59" cy="50" rx="56" ry="31" fill="hsl(var(--primary-mark))" />
      <path
        d="M7 69c22-21 60 12 106-14-4 22-20 28-57 28C26 83 12 80 7 69Z"
        fill="hsl(var(--success-border))"
      />
      <g
        stroke="hsl(var(--foreground))"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="22" y="19" width="64" height="54" rx="6" fill="hsl(var(--surface))" />
        <path d="M37 13h34v12H37z" fill="hsl(var(--primary) / 0.48)" />
        <path d="m32 39 4 4 7-9m-11 20 4 4 7-9m8-11h19M51 54h11" fill="none" />
        <path d="m65 66 27-33 9 7-26 33-12 4z" fill="hsl(var(--primary) / 0.7)" />
        <path d="m65 66 10 7m14-37 10 8m-37 33 9-2" fill="none" />
      </g>
    </svg>
  );
}
