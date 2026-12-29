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

export function AgentMemberArt() {
  return (
    <svg className={styles.art} viewBox="0 0 145 112" fill="none" aria-hidden="true">
      <circle cx="111" cy="31" r="24" fill="hsl(var(--warning-soft))" />
      <path d="M5 70Q24 24 68 23T142 70Q145 104 64 104T5 70" fill="hsl(var(--primary-mark))" />
      <path
        d="M8 85Q42 60 86 79T139 66Q143 105 62 104 16 104 8 85"
        fill="hsl(var(--success-soft))"
      />
      <g stroke="hsl(var(--foreground))" strokeWidth="2.6" transform="rotate(-9 70 58)">
        <rect x="17" y="25" width="104" height="65" rx="10" fill="hsl(var(--card))" />
        <path d="M18 41h102" />
        <path d="M19 39v-5q0-8 8-8h84q9 0 9 8v5" fill="hsl(var(--primary) / .65)" stroke="none" />
        <circle cx="43" cy="56" r="8" fill="hsl(var(--primary-mark))" />
        <path d="M29 78q1-12 14-12t14 12Z" fill="hsl(var(--primary-mark))" />
        <path d="M69 55h35M69 65h24" strokeLinecap="round" />
      </g>
      <circle
        cx="112"
        cy="78"
        r="22"
        stroke="hsl(var(--foreground))"
        strokeWidth="2.6"
        fill="hsl(var(--success))"
      />
      <path
        d="m101 78 8 8 14-16"
        stroke="hsl(var(--success-foreground))"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AgentHomeDisclosure({
  children,
  count,
  description,
  icon: Icon,
  label,
  testId,
}: Readonly<{
  children: ReactNode;
  count?: string;
  description?: string;
  icon?: LucideIcon;
  label: string;
  testId: string;
}>) {
  return (
    <details className={styles.disclosure} data-slot="card" data-testid={testId}>
      <summary className={styles.summary}>
        {Icon && <Icon aria-hidden="true" />}
        <span className={styles.label}>
          {label}
          {description && (
            <span className="block text-sm font-normal text-muted-foreground">{description}</span>
          )}
        </span>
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
      <RowList
        id="agent-preview-list"
        className={styles.membersList}
        data-testid="agent-home-members-list"
      >
        {members.map(member => (
          <Row key={member.id} title={member.name ?? emptyLabel} href={member.href} linkAs={Link} />
        ))}
        <Row title={listLabel} href="/agent/clients" linkAs={Link} />
      </RowList>
    </>
  );
}
