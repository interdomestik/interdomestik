import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

export type DraftScope = Readonly<{ tenantId: string; branchId: string }>;
export type FollowUpOwner = DraftScope &
  Readonly<{ userId: string; role: string; active: boolean }>;
export type DraftSnapshot = DraftScope &
  Readonly<{
    id: string;
    creatorId: string;
    followUpOwnerId: string;
    state: 'internal' | 'converted';
    revision: number;
  }>;
type StaffActor = DraftScope & { userId: string };
export type MemberVerification = DraftScope &
  Readonly<{
    id: string;
    actorId: string;
    draftId: string;
    draftRevision: number;
    memberId: string;
    memberTenantId: string;
    caseFieldsDigest: string;
    state: 'verified' | 'revoked';
    issuedAtMs: number;
    expiresAtMs: number;
  }>;
export type ConversionEligibility = Readonly<{
  verificationId: string;
  caseFieldsDigest: string;
  eligible: boolean;
  legalAcceptanceVerified: boolean;
}>;

export function activeDraftStaff(
  authority: TenantAuthority | null,
  active: boolean
): StaffActor | null {
  if (!authority || active !== true) return null;
  try {
    const { purpose, tenantId, accessTenantId, principal } = readTenantAuthority(authority);
    if (
      purpose !== 'session' ||
      accessTenantId !== tenantId ||
      principal?.role !== 'staff' ||
      !principal.userId ||
      !principal.branchId?.trim()
    ) {
      return null;
    }
    return { tenantId, branchId: principal.branchId, userId: principal.userId };
  } catch {
    return null;
  }
}

export function sameDraftBranch(left: DraftScope, right: DraftScope): boolean {
  return left.tenantId === right.tenantId && left.branchId === right.branchId;
}

export function followsUp(
  owner: FollowUpOwner | null,
  scope: DraftScope,
  expectedId: string
): boolean {
  return (
    owner?.active === true &&
    owner.role === 'staff' &&
    owner.userId === expectedId &&
    sameDraftBranch(owner, scope)
  );
}

export function isVerifiedConversion(
  verification: MemberVerification | null,
  eligibility: ConversionEligibility | null,
  actor: StaffActor,
  draft: DraftSnapshot,
  nowMs: number
): verification is MemberVerification {
  return (
    verification?.state === 'verified' &&
    Boolean(verification.id.trim() && verification.memberId.trim()) &&
    sameDraftBranch(verification, actor) &&
    verification.memberTenantId === actor.tenantId &&
    verification.actorId === actor.userId &&
    verification.draftId === draft.id &&
    verification.draftRevision === draft.revision &&
    Number.isSafeInteger(nowMs) &&
    Number.isSafeInteger(verification.issuedAtMs) &&
    Number.isSafeInteger(verification.expiresAtMs) &&
    verification.issuedAtMs <= nowMs &&
    nowMs < verification.expiresAtMs &&
    /^[\da-f]{64}$/.test(verification.caseFieldsDigest) &&
    eligibility?.eligible === true &&
    eligibility.legalAcceptanceVerified === true &&
    eligibility.verificationId === verification.id &&
    eligibility.caseFieldsDigest === verification.caseFieldsDigest
  );
}
