import { toLinkPathSegment } from '@/lib/link-path-segment';
import { Button } from '@interdomestik/ui';

type HandoffClaim = {
  id: string;
  claimNumber: string | null;
  title: string | null;
  status: string | null;
};

/**
 * The claim a handoff refers to. A member draft keeps its label for context but gets no link:
 * staff cannot open a claim before the member submits it.
 */
export function SupportHandoffClaimLink({
  claim,
  fallbackLabel,
  noClaimLabel,
  locale,
}: Readonly<{
  claim: HandoffClaim | null;
  fallbackLabel: string;
  noClaimLabel: string;
  locale: string;
}>) {
  if (!claim) return <div className="mt-1 text-xs text-muted-foreground">{noClaimLabel}</div>;
  const label = claim.claimNumber || claim.title || fallbackLabel;
  const segment = toLinkPathSegment(claim.id);
  if (claim.status === 'draft' || segment === null) {
    return (
      <div
        className="mt-1 text-xs text-muted-foreground"
        data-testid={claim.status === 'draft' ? 'staff-support-handoff-claim-draft' : undefined}
      >
        {label}
      </div>
    );
  }
  return (
    <Button asChild variant="link" size="sm" className="min-h-11 px-0 py-1 text-xs">
      {/* Full-page navigation provides a same-origin referrer in browsers without Navigation API. */}
      <a href={`/${locale}/staff/claims/${segment}`} data-testid="staff-support-handoff-claim-link">
        {label}
      </a>
    </Button>
  );
}
