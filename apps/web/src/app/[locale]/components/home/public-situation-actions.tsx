import { useTranslations } from 'next-intl';
import { closedSituationHref } from './closed-situation-guidance';
import { HOME_ANCHORS } from './home-anchors';
import { PublicEntryFlightAction } from './public-entry-flight-action';
import { PublicEntryInjuryAction } from './public-entry-injury-action';
import type { PublicEntryIntent } from './public-entry-intent';
import { PublicEntryPropertyAction } from './public-entry-property-action';
import { PublicEntryVehicleAction } from './public-entry-vehicle-action';

type PublicSituationActionsProps = Readonly<{ publicIntakeOpen: boolean }>;

export function PublicSituationActions({ publicIntakeOpen }: PublicSituationActionsProps) {
  const t = useTranslations('hero.publicEntry');
  const situation = (intent: PublicEntryIntent) => ({
    closedHref: publicIntakeOpen ? undefined : closedSituationHref(intent),
    label: t(intent),
  });

  return (
    <ul
      id={HOME_ANCHORS.choices}
      tabIndex={-1}
      data-testid="public-entry-situations"
      className="scroll-mt-24 grid grid-cols-1 outline-none md:grid-cols-[3fr_2fr] md:grid-rows-3 md:gap-x-4"
    >
      <li className="mb-2.5 md:row-span-3 md:mb-0">
        <PublicEntryVehicleAction
          {...situation('vehicle')}
          reassurance={{ body: t('reassuranceBody'), title: t('reassuranceTitle') }}
        />
      </li>
      {/* The three other situations are one card with rules between them, not three boxes. */}
      <li className="rounded-t-[1.375rem] border border-border">
        <PublicEntryInjuryAction {...situation('injury')} />
      </li>
      <li className="border-x border-border">
        <PublicEntryPropertyAction {...situation('property')} />
      </li>
      <li className="rounded-b-[1.375rem] border border-border">
        <PublicEntryFlightAction {...situation('flight')} />
      </li>
    </ul>
  );
}
