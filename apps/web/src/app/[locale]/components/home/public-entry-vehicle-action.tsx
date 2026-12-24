'use client';

import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { Car } from 'lucide-react';
import { usePublicEntryActivation } from './public-entry-activation';
import { PublicSituationCardBody, situationCardClassName } from './public-situation-card';

type PublicEntryVehicleActionProps = Readonly<{
  /** Guidance on this page while the public intake is closed. */
  closedHref?: string;
  label: string;
}>;

export function PublicEntryVehicleAction({ closedHref, label }: PublicEntryVehicleActionProps) {
  const activation = usePublicEntryActivation('vehicle');
  return (
    <a
      data-testid="public-entry-vehicle"
      href={closedHref ?? PUBLIC_FREE_START_ANCHOR_HREF}
      data-public-entry-ready={activation.ready}
      onClick={closedHref ? undefined : activation.onClick}
      className={situationCardClassName}
    >
      <PublicSituationCardBody icon={Car} label={label} />
    </a>
  );
}
