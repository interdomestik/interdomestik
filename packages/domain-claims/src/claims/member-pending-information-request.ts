import {
  and,
  asc,
  claimInformationRequestEvidence,
  claimInformationRequests,
  claims,
  eq,
  type TenantTransaction,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
  type TenantAuthorityDescriptor,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { withTenant } from '@interdomestik/database/tenant-security';
import { notExists } from 'drizzle-orm';
import { isMemberUploadRole } from './member-upload-role';

type PendingRequestScope = Pick<
  TenantAuthorityDescriptor,
  'tenantId' | 'accessTenantId' | 'purpose' | 'principal'
>;

function pendingRequestMember({
  tenantId,
  accessTenantId,
  purpose,
  principal,
}: PendingRequestScope) {
  if (
    purpose !== 'session' ||
    tenantId !== accessTenantId ||
    !principal ||
    !isMemberUploadRole(principal.role)
  ) {
    return null;
  }
  return { tenantId, principal };
}

export function memberPendingInformationRequests(
  tx: TenantTransaction,
  scope: PendingRequestScope
) {
  const member = pendingRequestMember(scope);
  if (!member) return null;
  const { tenantId, principal } = member;

  // A submitted document makes the next action the office's, even while the request is open.
  const submittedEvidence = tx
    .select({ requestId: claimInformationRequestEvidence.requestId })
    .from(claimInformationRequestEvidence)
    .where(
      and(
        eq(claimInformationRequestEvidence.tenantId, tenantId),
        eq(claimInformationRequestEvidence.claimId, claimInformationRequests.claimId),
        eq(claimInformationRequestEvidence.requestId, claimInformationRequests.id)
      )
    );

  return tx
    .select({
      claimId: claimInformationRequests.claimId,
      requestId: claimInformationRequests.id,
      requestedInformation: claimInformationRequests.requestedInformation,
      explanationForMember: claimInformationRequests.explanationForMember,
      dueAt: claimInformationRequests.dueAt,
    })
    .from(claimInformationRequests)
    .innerJoin(
      claims,
      and(
        eq(claims.id, claimInformationRequests.claimId),
        eq(claims.tenantId, claimInformationRequests.tenantId)
      )
    )
    .where(
      withTenant(
        tenantId,
        claimInformationRequests.tenantId,
        and(
          eq(claims.userId, principal.userId),
          eq(claimInformationRequests.status, 'open'),
          notExists(submittedEvidence)
        )
      )
    )
    .orderBy(asc(claimInformationRequests.dueAt), asc(claimInformationRequests.id));
}

export async function getMemberPendingInformationRequest(authority: TenantAuthority) {
  if (!pendingRequestMember(readTenantAuthority(authority))) return null;
  const requests = await withTenantAuthority(
    authority,
    async tx => (await memberPendingInformationRequests(tx, readTenantAuthority(authority))) ?? []
  );

  const [request] = requests;
  if (!request) return null;
  return {
    ...request,
    dueAt: request.dueAt.toISOString(),
    waitingClaimIds: [...new Set(requests.map(({ claimId }) => claimId))],
  };
}
