import type { ClaimItem, ClaimsScope } from './list';
import { resolveClaimLifecycleReadProjection } from './lifecycle-read-model';

type ClaimListRow = {
  id: string;
  title: string | null;
  status: string | null;
  caseLifecycleState: string | null;
  recoveryLifecycleState: string | null;
  createdAt: Date | null;
  companyName: string | null;
  claimAmount: string | null;
  currency: string | null;
  category: string | null;
  claimantName: string | null;
  claimantEmail: string | null;
  claimNumber: string | null;
};

export function mapClaimsToResponse(
  rows: ClaimListRow[],
  scope: ClaimsScope,
  unreadCounts: Map<string, number>
): ClaimItem[] {
  return rows.map(row => {
    const lifecycle = resolveClaimLifecycleReadProjection(row);

    return {
      id: row.id,
      title: row.title,
      status: lifecycle.status,
      createdAt: row.createdAt ? row.createdAt.toISOString() : null,
      companyName: row.companyName,
      claimAmount: row.claimAmount,
      currency: row.currency,
      category: row.category,
      claimantName: row.claimantName,
      claimantEmail: row.claimantEmail,
      claimNumber: row.claimNumber,
      unreadCount: scope === 'member' ? 0 : unreadCounts.get(row.id) || 0,
    };
  });
}
