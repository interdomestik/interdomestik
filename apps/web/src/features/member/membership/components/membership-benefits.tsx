'use client';

import { Link } from '@/i18n/routing';
import { ChartNoAxesColumnIncreasing, FileCheck, MessageSquare } from 'lucide-react';
import { useTranslations } from 'next-intl';

const benefits = [
  {
    key: 'guidance',
    href: '/member/help',
    Icon: MessageSquare,
    tone: 'text-[hsl(var(--warning-soft-foreground))] fill-[hsl(var(--warning-soft))]',
  },
  {
    key: 'documents',
    href: '/member/documents',
    Icon: FileCheck,
    tone: 'text-[hsl(var(--success-soft-foreground))] fill-[hsl(var(--success-soft))]',
  },
  {
    key: 'review',
    href: '/member/claims',
    Icon: ChartNoAxesColumnIncreasing,
    tone: 'text-primary fill-primary/10',
  },
] as const;

export function MembershipBenefits() {
  const t = useTranslations('membership.overview');
  return (
    <section
      aria-labelledby="membership-benefits-title"
      className="min-w-0 overflow-hidden rounded-[1.25rem] border border-border bg-[hsl(var(--surface))] shadow-[var(--home-shadow)]"
    >
      <header className="flex min-h-[5.125rem] items-center justify-between gap-1 bg-[hsl(var(--primary-soft))] ps-[1.125rem]">
        <h2
          id="membership-benefits-title"
          className="text-lg font-bold leading-tight tracking-tight"
        >
          {t('benefitsTitle')}
        </h2>
        <BenefitsArt />
      </header>
      <ul className="divide-y divide-border px-[1.125rem]" data-testid="membership-benefits">
        {benefits.map(({ key, href, Icon, tone }) => (
          <li key={key} className="flex min-w-0 items-center gap-3.5 py-3">
            <Icon aria-hidden="true" className={`size-7 shrink-0 ${tone}`} />
            <div className="min-w-0">
              <Link
                href={href}
                className="inline-flex min-h-11 min-w-11 items-center font-bold text-primary underline"
              >
                {t(`benefits.${key}.title`)}
              </Link>
              <p className="text-sm text-muted-foreground">{t(`benefits.${key}.line`)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The benefits illustration from the approved view, using the member theme colours.
function BenefitsArt() {
  return (
    <svg
      aria-hidden="true"
      className="h-auto w-[38%] max-w-[8.5rem] shrink-0 self-end"
      viewBox="0 0 154 96"
      fill="none"
    >
      <circle cx="97" cy="48" r="36" className="fill-[hsl(var(--warning-border))]" />
      <path d="M3 79Q44 47 84 68Q130 44 154 65V96H3" className="fill-[hsl(var(--success-soft))]" />
      <path d="M0 96Q32 64 81 84Q133 61 154 74V96" className="fill-[hsl(var(--success)/.5)]" />
      <path d="M0 96Q26 82 65 90Q126 72 154 88V96" className="fill-[hsl(var(--success))]" />
      <g
        className="stroke-foreground"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M13 22q4-5 9 0 5-5 10 0M124 19q3-4 7 0 4-4 8 0"
          className="stroke-muted-foreground"
        />
        <g transform="rotate(6 76 57)">
          <rect x="50" y="23" width="52" height="61" rx="6" className="fill-primary/50" />
          <rect x="55" y="28" width="42" height="51" rx="3" className="fill-card" />
          <rect
            x="65"
            y="19"
            width="22"
            height="12"
            rx="4"
            className="fill-[hsl(var(--primary-soft))]"
          />
          <path
            d="m61 44 3 3 5-7m-8 17 3 3 5-7m-8 16 3 3 5-7"
            className="stroke-[hsl(var(--success))]"
          />
          <path d="M74 44h15M74 57h15M74 69h12" className="stroke-muted-foreground" />
        </g>
        <path
          d="M14 43q0-7 7-7h26q7 0 7 7v12q0 7-7 7H34l-9 7v-7h-4q-7 0-7-7z"
          className="fill-[hsl(var(--warning-border))]"
        />
        <path d="M24 47h20M24 53h12m109 32-15-14" />
        <path d="m117 69 15 14" strokeWidth="9" />
        <path d="m117 69 15 14" strokeWidth="4.7" className="stroke-[hsl(var(--warning-border))]" />
        <circle cx="105" cy="57" r="19" className="fill-primary/50" />
        <circle cx="105" cy="57" r="14.5" className="fill-[hsl(var(--primary-soft))]" />
        <path d="M96 58q0-7 7-9" className="stroke-card" strokeWidth="4" />
        <path d="M37 86h74" />
      </g>
    </svg>
  );
}
