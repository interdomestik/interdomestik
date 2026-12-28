import { Link } from '@/i18n/routing';
import { getTranslations } from 'next-intl/server';
import { Button, Row, RowList } from '@interdomestik/ui';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import styles from './agent-home.module.css';

export function AgentPhoneArt() {
  return (
    <svg className={styles.art} viewBox="0 0 120 86" fill="none" aria-hidden="true">
      <ellipse cx="60" cy="49" rx="56" ry="34" fill="hsl(var(--primary-mark))" />
      <circle cx="84" cy="24" r="21" fill="hsl(var(--warning-soft))" />
      <path
        d="M7 65c21-19 46-19 67-9 16 8 28 4 42-7-5 24-26 34-56 34C34 83 14 77 7 65Z"
        fill="hsl(var(--success-soft))"
      />
      <rect
        x="30"
        y="10"
        width="39"
        height="66"
        rx="7"
        fill="currentColor"
        stroke="hsl(var(--foreground))"
        strokeWidth="2"
      />
      <rect
        x="35"
        y="16"
        width="29"
        height="49"
        rx="3"
        fill="hsl(var(--card))"
        stroke="hsl(var(--foreground))"
        strokeWidth="2"
      />
      <path
        d="M46 71h7M57 22h42q6 0 6 6v20q0 6-6 6H82L68 65V54H57q-6 0-6-6V28q0-6 6-6Z"
        fill="hsl(var(--primary-mark))"
        stroke="hsl(var(--foreground))"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M62 35h28m-28 8h16"
        stroke="hsl(var(--foreground))"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AgentHomeDisclosure({
  children,
  count,
  icon: Icon,
  label,
  open,
  testId,
}: Readonly<{
  children: ReactNode;
  count?: string;
  icon?: LucideIcon;
  label: string;
  open?: boolean;
  testId: string;
}>) {
  return (
    <details open={open} className={styles.disclosure} data-slot="card" data-testid={testId}>
      <summary className={styles.summary}>
        {Icon && <Icon aria-hidden="true" />}
        <span className={styles.label}>{label}</span>
        {count && <span data-testid="agent-home-member-count">{count}</span>}
        <ChevronDown aria-hidden="true" className={styles.chevron} />
      </summary>
      <div className={styles.body}>{children}</div>
    </details>
  );
}

export async function AgentHomeReadError({ locale }: Readonly<{ locale: string }>) {
  const t = await getTranslations('common.officeList');
  return (
    <div role="alert">
      <p>{t('readFailed')}</p>
      <Button asChild variant="outline" className="min-h-11 min-w-11 whitespace-normal">
        <a href={`/${locale}/agent`}>{t('retry')}</a>
      </Button>
    </div>
  );
}

export function AgentHomeMembersList({
  members,
  emptyLabel,
  listLabel,
}: Readonly<{
  members: readonly { id: string; name: string | null; href?: string }[];
  emptyLabel: string;
  listLabel: string;
}>) {
  return (
    <>
      {members.length === 0 && <p>{emptyLabel}</p>}
      <RowList className={styles.membersList} data-testid="agent-home-members-list">
        {members.map(member => (
          <Row key={member.id} title={member.name ?? emptyLabel} href={member.href} linkAs={Link} />
        ))}
        <Row title={listLabel} href="/agent/clients" linkAs={Link} />
      </RowList>
    </>
  );
}
