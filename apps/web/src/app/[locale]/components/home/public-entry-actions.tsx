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

/** What a member has from today, beside what anybody does right after an accident. */
export function PublicEntryActions({ publicIntakeOpen }: PublicEntryActionsProps) {
  const t = useTranslations('hero.publicEntry');
  return (
    <>
      <div className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-2 min-[900px]:gap-5">
        <div className="flex min-w-0 flex-col items-start gap-3 rounded-[1.375rem] bg-primary-soft p-[16px] sm:p-6 min-[900px]:justify-center">
          <h2 className="!text-[1.375rem]">{t('today.title')}</h2>
          <p>{t('today.body')}</p>
          <a href={`#${MEMBERSHIP_STORY_ID}`} className={linkClassName}>
            {t('today.link')}
          </a>
        </div>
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
          <p className="text-[0.95rem] text-muted-foreground">
            {t('after.free')} {t('privacyBody')}
          </p>
          <EmergencyNote />
        </section>
      </div>
      {publicIntakeOpen ? null : (
        <div>
          <ClosedSituationGuidance />
        </div>
      )}
    </>
  );
}
