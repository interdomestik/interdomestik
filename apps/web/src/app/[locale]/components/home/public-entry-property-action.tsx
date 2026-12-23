'use client';

import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { House } from 'lucide-react';
import { usePublicEntryActivation } from './public-entry-activation';
import { PublicSituationCardBody, situationCardClassName } from './public-situation-card';

type PublicEntryPropertyActionProps = Readonly<{ label: string }>;

export function PublicEntryPropertyAction({ label }: PublicEntryPropertyActionProps) {
  const activation = usePublicEntryActivation('property');
  return (
    <a
      data-testid="public-entry-property"
      href={PUBLIC_FREE_START_ANCHOR_HREF}
      data-public-entry-ready={activation.ready}
      onClick={activation.onClick}
      className={situationCardClassName}
    >
      <PublicSituationCardBody icon={House} label={label} tone="bg-[#fff2da] text-[#884b03]" />
    </a>
  );
}
