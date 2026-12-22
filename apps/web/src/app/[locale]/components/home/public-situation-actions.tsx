import { useTranslations } from 'next-intl';
import { PublicEntryFlightAction } from './public-entry-flight-action';
import { PublicEntryInjuryAction } from './public-entry-injury-action';
import { PublicEntryPropertyAction } from './public-entry-property-action';
import { PublicEntryVehicleAction } from './public-entry-vehicle-action';

export function PublicSituationActions() {
  const t = useTranslations('hero.publicEntry');

  return (
    <ul
      data-testid="public-entry-situations"
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3.5"
    >
      <li className="sm:col-span-3">
        <PublicEntryVehicleAction label={t('vehicle')} />
      </li>
      <li>
        <PublicEntryInjuryAction label={t('injury')} />
      </li>
      <li>
        <PublicEntryPropertyAction label={t('property')} />
      </li>
      <li>
        <PublicEntryFlightAction label={t('flight')} />
      </li>
    </ul>
  );
}
