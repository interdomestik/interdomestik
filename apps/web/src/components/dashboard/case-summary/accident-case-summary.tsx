import type { ElementType, ReactNode } from 'react';

import type { CaseSummary } from '@interdomestik/domain-member';
import { Row } from '@interdomestik/ui';

export type CaseSummaryLabels = Readonly<{
  nextStepValue: string;
  referenceFallback: string;
  statusValue: string;
}>;

export type CaseSummaryCardProps = Readonly<{
  /** The status, whether it is the member's turn, and the reference. */
  detail: ReactNode;
  /** Undefined for an id without an addressable page. */
  href: string | undefined;
  linkAs: ElementType;
  summary: CaseSummary;
  title: string;
}>;

/** One case as a row of the shared list; the whole row opens it. */
export function CaseSummaryCard({ detail, href, linkAs, title }: CaseSummaryCardProps) {
  return <Row title={title} detail={detail} href={href} linkAs={linkAs} />;
}
