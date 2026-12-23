'use client';

import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { HeartPulse } from 'lucide-react';
import { dispatchPublicEntryIntent } from './public-entry-intent';
import { PublicSituationCardBody, situationCardClassName } from './public-situation-card';

type PublicEntryInjuryActionProps = Readonly<{
  /** Guidance on this page while the public intake is closed. */
  closedHref?: string;
  label: string;
}>;

export function PublicEntryInjuryAction({ closedHref, label }: PublicEntryInjuryActionProps) {
  return (
    <a
      data-testid="public-entry-injury"
      href={closedHref ?? PUBLIC_FREE_START_ANCHOR_HREF}
      onClick={closedHref ? undefined : () => dispatchPublicEntryIntent('injury')}
      className={situationCardClassName}
    >
      <PublicSituationCardBody icon={HeartPulse} label={label} tone="bg-[#feecf2] text-[#af264a]" />
    </a>
  );
}
