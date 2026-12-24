import type { ClaimPack } from '@interdomestik/domain-claims/claim-pack';
import { ArrowRight } from 'lucide-react';

import { Link } from '@/i18n/routing';

import { PRIMARY_ACTION_CLASS } from '../free-start-intake-shell/organizer-styles';
import type { ResultCopy } from './result-copy';

type Props = Readonly<{
  confidence: ClaimPack['confidence'];
  ctaHref: string;
  ctaLabel: string;
  t: ResultCopy;
}>;

export function ResultOverview({ confidence, ctaHref, ctaLabel, t }: Props) {
  return (
    <section className="grid gap-6 py-8 min-[900px]:grid-cols-[22rem_minmax(0,1fr)] min-[900px]:gap-12">
      <div className="min-w-0 space-y-3 rounded-panel bg-primary-soft p-5 sm:p-6">
        <p className="type-small">{t('preparation.eyebrow')}</p>
        <div data-testid="claim-pack-confidence-level" className="flex items-end gap-3">
          <span className="text-5xl font-[660] leading-none tracking-[-0.045em]">
            {confidence.score}
          </span>
          <span className="pb-1 text-muted-foreground">/ 100</span>
        </div>
        <h4 className="text-[1.375rem] font-[670] leading-tight tracking-[-0.025em]">
          {t(`preparation.levels.${confidence.level}`)}
        </h4>
        <p className="text-muted-foreground">{t('preparation.note')}</p>
      </div>
      <div data-testid="claim-pack-next-step" className="min-w-0 space-y-3 self-center">
        <p className="type-small">{t('nextStep.eyebrow')}</p>
        <h4 className="text-[1.375rem] font-[670] leading-tight tracking-[-0.025em]">
          {t('nextStep.heading')}
        </h4>
        <p className="text-muted-foreground">{t(`nextStep.levels.${confidence.level}`)}</p>
        <Link href={ctaHref} className={`${PRIMARY_ACTION_CLASS} forced-colors:outline`}>
          {ctaLabel}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
