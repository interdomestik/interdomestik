'use client';

import { Link } from '@/i18n/routing';
import { Plane } from 'lucide-react';
import { dispatchPublicEntryIntent } from './public-entry-intent';
import { PublicSituationCardBody, situationCardClassName } from './public-situation-card';

type PublicEntryFlightActionProps = Readonly<{ label: string }>;

export function PublicEntryFlightAction({ label }: PublicEntryFlightActionProps) {
  return (
    <Link
      data-testid="public-entry-flight"
      href="#flight-guidance"
      onClick={() => dispatchPublicEntryIntent('flight')}
      className={situationCardClassName}
    >
      <PublicSituationCardBody icon={Plane} label={label} tone="bg-[#f0edff] text-[#5541a2]" />
    </Link>
  );
}
