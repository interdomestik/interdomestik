'use client';

import type { ClaimPack } from '@interdomestik/domain-claims/claim-pack';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import { EvidenceSection } from './claim-pack-result/evidence-section';
import { LetterSection } from './claim-pack-result/letter-section';
import { ResultOverview } from './claim-pack-result/result-overview';
import { TimelineSection } from './claim-pack-result/timeline-section';
import { QUESTION_HEADING_CLASS } from './journey-styles';

export type ClaimPackResultProps = Readonly<{
  ctaHref?: string;
  ctaLabel?: string;
  pack: ClaimPack;
  truthBody?: string;
}>;

export function ClaimPackResult({ ctaHref, ctaLabel, pack, truthBody }: ClaimPackResultProps) {
  const t = useTranslations('freeStart.result');
  const articleRef = useRef<HTMLElement>(null);
  // The result replaces a longer view, so its headline is brought below the sticky header.
  useEffect(() => {
    articleRef.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }, []);
  const resolvedHref = ctaHref ?? pack.recommendedNextStep.ctaHref;
  const resolvedLabel = ctaLabel ?? t('nextStep.defaultCta');

  return (
    <article
      ref={articleRef}
      data-testid="claim-pack-result"
      aria-labelledby="claim-pack-result-heading"
      className="scroll-mt-36 divide-y divide-border sm:scroll-mt-28"
    >
      <header className="max-w-[46rem] space-y-3 pb-8">
        <p className="type-small font-[640]">{t('badge')}</p>
        <h3 id="claim-pack-result-heading" className={QUESTION_HEADING_CLASS}>
          {t('heading')}
        </h3>
        <p className="text-muted-foreground">{truthBody ?? t('body')}</p>
      </header>
      <ResultOverview
        confidence={pack.confidence}
        ctaHref={resolvedHref}
        ctaLabel={resolvedLabel}
        t={t}
      />
      <EvidenceSection checklist={pack.evidenceChecklist} t={t} />
      <LetterSection letter={pack.letter} t={t} />
      <TimelineSection timeline={pack.timeline} t={t} />
      <p className="type-small pt-6">{t('disclaimer')}</p>
    </article>
  );
}
