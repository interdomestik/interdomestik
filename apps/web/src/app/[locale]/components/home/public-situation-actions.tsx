import { useTranslations } from 'next-intl';
import { closedSituationHref } from './closed-situation-guidance';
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
      data-testid="public-entry-situations"
      className="grid grid-cols-1 gap-2.5 md:grid-cols-[repeat(auto-fit,minmax(max(14rem,30%),1fr))] sm:gap-3.5"
    >
      <li className="col-span-full">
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
