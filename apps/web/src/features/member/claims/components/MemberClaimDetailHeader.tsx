'use client';

import { Link } from '@/i18n/routing';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import styles from './member-claim-detail.module.css';
import { revealClaimSection } from './member-claim-section';

export const MEMBER_CLAIM_DETAIL_SECTION_IDS = Object.freeze({
  progress: 'member-claim-detail-progress',
  evidence: 'member-claim-detail-evidence',
  history: 'member-claim-detail-history',
  messaging: 'member-claim-detail-messaging',
} as const);

export function MemberClaimDetailHeader({
  title,
  phase,
  nextStep,
}: Readonly<{ title: string; phase: ReactNode; nextStep: ReactNode }>) {
  const t = useTranslations('claims.detail.continuity');
  // Section links follow the disclosure order beneath the phase marks.
  const sectionLinks = [
    { id: MEMBER_CLAIM_DETAIL_SECTION_IDS.history, label: t('history') },
    { id: MEMBER_CLAIM_DETAIL_SECTION_IDS.progress, label: t('progress') },
    {
      id: MEMBER_CLAIM_DETAIL_SECTION_IDS.messaging,
      label: t('messages'),
    },
    { id: MEMBER_CLAIM_DETAIL_SECTION_IDS.evidence, label: t('evidence') },
  ];

  return (
    <div className={styles.head} data-testid="member-claim-head">
      <header className="min-w-0">
        <p className={styles.back}>
          <Link href="/member/claims" data-slot="page-head-back">
            <ArrowLeft aria-hidden="true" data-testid="member-claim-back-icon" />
            {t('backToCases')}
          </Link>
        </p>
        <h1>{title}</h1>
      </header>

      <div className={styles.focus} data-testid="member-case-focus">
        {nextStep}
        {phase}

        <nav aria-label={t('sectionNavigation')} className="sr-only focus-within:not-sr-only">
          <ul className="flex flex-wrap gap-x-5 gap-y-1 whitespace-normal">
            {sectionLinks.map(section => (
              <li key={section.id} className="min-w-0 max-w-full">
                <SectionJumpLink
                  href={`#${section.id}`}
                  className="flex min-h-11 items-center rounded-md [overflow-wrap:anywhere] px-2 text-sm font-medium text-primary focus:outline focus:outline-2 focus:outline-ring"
                >
                  {section.label}
                </SectionJumpLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}

function SectionJumpLink({
  href,
  children,
  ...props
}: Readonly<React.ComponentPropsWithoutRef<'a'>>) {
  return (
    <a
      {...props}
      href={href}
      onClick={event => {
        const page = event.currentTarget.closest('[data-testid="member-claim-detail-page"]');
        const target = href && page?.querySelector<HTMLElement>(href);
        if (target) {
          revealClaimSection(target);
          target.focus({ preventScroll: true });
        }
      }}
    >
      {children}
    </a>
  );
}
