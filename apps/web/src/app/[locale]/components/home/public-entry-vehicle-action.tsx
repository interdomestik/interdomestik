'use client';

import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { Car, ChevronRight, TriangleAlert } from 'lucide-react';
import { usePublicEntryActivation } from './public-entry-activation';
import styles from './public-home.module.css';
import { PublicSituationCardBody, situationCardClassName } from './public-situation-card';

type PublicEntryVehicleActionProps = Readonly<{
  /** Guidance on this page while the public intake is closed. */
  closedHref?: string;
  label: string;
  prominent?: boolean;
}>;

export function PublicEntryVehicleAction({
  closedHref,
  label,
  prominent,
}: PublicEntryVehicleActionProps) {
  const activation = usePublicEntryActivation('vehicle');
  return (
    <a
      data-testid={prominent ? 'public-home-accident' : 'public-entry-vehicle'}
      href={closedHref ?? PUBLIC_FREE_START_ANCHOR_HREF}
      data-public-entry-ready={activation.ready}
      onClick={closedHref ? undefined : activation.onClick}
      className={prominent ? styles.accident : situationCardClassName}
    >
      {prominent ? (
        <>
          <TriangleAlert size={20} aria-hidden="true" />
          <span>{label}</span>
          <ChevronRight size={20} aria-hidden="true" />
        </>
      ) : (
        <PublicSituationCardBody icon={Car} label={label} />
      )}
    </a>
  );
}
