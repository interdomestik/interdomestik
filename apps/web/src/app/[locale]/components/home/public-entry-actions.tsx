import { MEMBERSHIP_STORY_ID } from '@/lib/public-membership-entry';
import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ClosedSituationGuidance } from './closed-situation-guidance';
import { HOME_ANCHORS } from './home-anchors';
import { PublicSituationActions } from './public-situation-actions';

type PublicEntryActionsProps = Readonly<{ publicIntakeOpen: boolean }>;

const linkClassName =
  'inline-flex min-h-11 min-w-11 items-center rounded-md font-[640] text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline';

function EmergencyNote() {
  const t = useTranslations('hero.publicEntry');
  return (
    <p
      data-testid="public-entry-emergency"
      className="flex items-start gap-[10px] rounded-2xl bg-[hsl(var(--warning-surface))] px-[14px] py-3 text-[0.95rem] forced-colors:border"
    >
      <ShieldAlert
        aria-hidden="true"
        className="mt-[0.1em] h-[20px] w-[20px] shrink-0 text-warning-soft-foreground"
      />
      <span className="min-w-0">{t('emergency')}</span>
    </p>
  );
}

/** What anybody does right after an accident, then what a member has from today. */
export function PublicEntryActions({ publicIntakeOpen }: PublicEntryActionsProps) {
  const t = useTranslations('hero.publicEntry');
  return (
    <>
      <section
        id={HOME_ANCHORS.afterAccident}
        aria-labelledby="public-after-title"
        className="flex min-w-0 scroll-mt-24 flex-col gap-3 rounded-[1.375rem] border border-border p-[16px] sm:p-6"
      >
        <h2 id="public-after-title" className="!text-[1.375rem]">
          {t('after.title')}
        </h2>
        <p data-testid="public-entry-reassurance">{t('after.body')}</p>
        <h3 className="text-[0.95rem] font-[650] text-muted-foreground">{t('after.what')}</h3>
        <PublicSituationActions publicIntakeOpen={publicIntakeOpen} />
        <p data-testid="home-flight-limit" className="text-[0.95rem]">
          {t('after.flights')}
        </p>
        <p className="text-[0.95rem] text-muted-foreground">
          {t('after.free')} {t('privacyBody')}
        </p>
        <EmergencyNote />
      </section>
      {/* A narrow strip as high as its words: it has little to say and takes no more room. */}
      <div
        data-testid="public-entry-today"
        className="flex min-w-0 flex-wrap items-center justify-between gap-x-8 gap-y-2 rounded-[1.375rem] bg-primary-soft p-[16px] sm:px-6"
      >
        <div className="min-w-0 flex-[1_1_20rem] space-y-1">
          <h2 className="!text-[1.375rem]">{t('today.title')}</h2>
          <p>{t('today.body')}</p>
        </div>
        <a href={`#${MEMBERSHIP_STORY_ID}`} className={linkClassName}>
          {t('today.link')}
        </a>
      </div>
      {publicIntakeOpen ? null : (
        <div>
          <ClosedSituationGuidance />
        </div>
      )}
    </>
  );
}
