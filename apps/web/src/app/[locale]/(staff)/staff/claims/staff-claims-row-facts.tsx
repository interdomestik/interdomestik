import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { ClaimStatusBadge } from '@/components/dashboard/claims/claim-status-badge';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { Fragment } from 'react';

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Number, company and origin, only what is there. */
export function caseDetail(claim: StaffClaimsListItem, tClaims: Translate) {
  const facts = [
    claim.claimNumber && (
      <span key="number" data-office-desktop="">
        <span className="sr-only">{tClaims('staff_queue.table.reference')} </span>
        <span data-testid="staff-claim-reference">{claim.claimNumber}</span>
      </span>
    ),
    claim.companyName && (
      <span key="company" data-office-desktop="">
        {claim.companyName}
      </span>
    ),
    claim.isDiasporaOrigin && (
      <span key="origin" data-office-desktop="" data-testid="staff-claim-origin-badge">
        {tClaims('staff_queue.origin_badge')}
      </span>
    ),
  ].filter(fact => typeof fact === 'object' && fact !== null);
  if (facts.length === 0) return null;
  return facts.map((fact, index) => (
    <Fragment key={fact.key}>
      {index > 0 && <span data-office-desktop=""> · </span>}
      {fact}
    </Fragment>
  ));
}

export function StaffPhase({
  claim,
  unavailable,
  picture,
}: Readonly<{ claim: StaffClaimsListItem; unavailable: string; picture?: boolean }>) {
  const phase = casePhaseFromStatus(claim.status);
  if (phase) return <CasePhase phase={phase} turn={null} size={picture ? 'label' : 'officeList'} />;
  if (claim.status) return <ClaimStatusBadge status={claim.status} plain />;
  return <span>{claim.stageLabel || unavailable}</span>;
}
