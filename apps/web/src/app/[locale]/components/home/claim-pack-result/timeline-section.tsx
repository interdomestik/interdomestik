import type { ClaimPack } from '@interdomestik/domain-claims/claim-pack';

import { getTimelineCopy, getTimelineRange, type ResultCopy } from './result-copy';

export function TimelineSection({
  timeline,
  t,
}: Readonly<{ timeline: ClaimPack['timeline']; t: ResultCopy }>) {
  return (
    <section
      data-testid="claim-pack-timeline"
      aria-labelledby="claim-pack-timeline-heading"
      className="space-y-5 py-8"
    >
      <div className="space-y-2">
        <h4
          id="claim-pack-timeline-heading"
          className="text-[1.375rem] font-[670] leading-tight tracking-[-0.025em]"
        >
          {t('timeline.heading')}
        </h4>
        <p className="text-muted-foreground">{t('timeline.intro')}</p>
      </div>
      <ol className="space-y-5">
        {timeline.milestones.map((milestone, index) => {
          const copy = getTimelineCopy(t, timeline.claimType, milestone.id);
          return (
            <li key={`${milestone.id}-${index}`} className="grid grid-cols-[2.5rem_1fr] gap-3">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-sm font-[680] text-primary"
              >
                {index + 1}
              </span>
              <div className="space-y-1 border-b border-border pb-5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="font-[640]">{copy.label}</p>
                  <p className="text-muted-foreground">
                    {getTimelineRange(t, milestone.estimatedRange)}
                  </p>
                </div>
                <p className="text-muted-foreground">{copy.description}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
