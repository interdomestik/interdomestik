import { ChevronRight } from 'lucide-react';
import * as React from 'react';

import type { LinkAs } from '../lib/link-target';

export interface MembershipCardProps extends LinkAs {
  /** valid = green, the one coloured card of a page; attention = amber; inactive = white. */
  tone: 'valid' | 'attention' | 'inactive';
  /** For example "Anëtarësia". */
  label: string;
  /** The state, or on a sample the place of the name. */
  title: React.ReactNode;
  detail?: React.ReactNode;
  /** The word "Shembull" on a public page. */
  sampleLabel?: string;
  /** The whole card opens this page. */
  href?: string;
  className?: string;
}

export function MembershipCard({
  tone,
  label,
  title,
  detail,
  sampleLabel,
  href,
  linkAs: LinkComponent = 'a',
  className,
}: Readonly<MembershipCardProps>) {
  const content = (
    <>
      <span data-slot="membership-card-head">
        <span>{label}</span>
        {sampleLabel ? <span>{sampleLabel}</span> : null}
        {href ? <ChevronRight aria-hidden="true" /> : null}
      </span>
      <span data-slot="membership-card-title">{title}</span>
      {detail ? <span data-slot="membership-card-detail">{detail}</span> : null}
    </>
  );
  const shared = { 'data-slot': 'membership-card', 'data-tone': tone, className };
  return href ? (
    <LinkComponent href={href} {...shared}>
      {content}
    </LinkComponent>
  ) : (
    <div {...shared}>{content}</div>
  );
}
