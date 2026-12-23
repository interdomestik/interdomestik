'use client';

import { Link } from '@/i18n/routing';
import { Plane } from 'lucide-react';
import { dispatchPublicEntryIntent } from './public-entry-intent';
import { PublicSituationCardBody, situationCardClassName } from './public-situation-card';

type PublicEntryFlightActionProps = Readonly<{
  /** Guidance on this page while the public intake is closed. */
  closedHref?: string;
  label: string;
}>;

export function PublicEntryFlightAction({ closedHref, label }: PublicEntryFlightActionProps) {
  const body = (
    <PublicSituationCardBody icon={Plane} label={label} tone="bg-[#f0edff] text-[#5541a2]" />
  );

  // The browser, not the router, has to follow this fragment: only then does it show the guidance.
  if (closedHref) {
    return (
      <a data-testid="public-entry-flight" href={closedHref} className={situationCardClassName}>
        {body}
      </a>
    );
  }

  return (
    <Link
      data-testid="public-entry-flight"
      href="#flight-guidance"
      onClick={() => dispatchPublicEntryIntent('flight')}
      className={situationCardClassName}
    >
      {body}
    </Link>
  );
}
