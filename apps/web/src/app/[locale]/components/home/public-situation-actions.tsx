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
      className="grid scroll-mt-24 grid-cols-[repeat(auto-fit,minmax(min(100%,9.25rem),1fr))] gap-2 outline-none min-[900px]:grid-cols-2"
    >
      <li>
        <PublicEntryVehicleAction {...situation('vehicle')} />
      </li>
      <li>
        <PublicEntryInjuryAction {...situation('injury')} />
      </li>
      <li>
        <PublicEntryPropertyAction {...situation('property')} />
      </li>
      <li>
        <PublicEntryFlightAction {...situation('flight')} />
      </li>
    </ul>
  );
}
