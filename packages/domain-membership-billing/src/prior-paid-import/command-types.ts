import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

/** B2a rehearsal contracts. These declarations grant no production command capability. */
export type PriorPaidOrigin = 'prior_paid_individual' | 'prior_paid_company';
export type PriorPaidScope = Readonly<{
  kind: 'individual_source' | 'company_year';
  id: string;
}>;
export type PriorPaidListRoot = Readonly<{
  tenantId: string;
  legalEntityId: string;
  listId: string;
  origin: PriorPaidOrigin;
  listDigest: string;
}>;
export type PriorPaidRowSubject = PriorPaidListRoot &
  Readonly<{
    importRowId: string;
    memberUserId: string;
    memberVerifiedAt: string;
    evidenceClass: 'invoice' | 'receipt';
    evidenceRef: string;
    sourcePaidThrough: string;
  }>;
export type PriorPaidPrincipal = Readonly<{
  authenticated: boolean;
  tenantId: string;
  homeTenantId: string;
  actorUserId: string;
  databaseActorUserId: string;
  databaseTenantId: string;
  sessionExpiresAt: string;
}>;
export type PriorPaidDesignation = Readonly<{
  tenantId: string;
  legalEntityId: string;
  targetKind: PriorPaidScope['kind'];
  targetId: string;
  actorUserId: string;
  issuerUserId: string;
  designationId: string;
  revision: number;
  validFrom: string;
  validUntil: string;
  revoked: boolean;
}>;
export type PriorPaidFinanceSource = PriorPaidRowSubject &
  Readonly<{
    handle: string;
    targetKind: PriorPaidScope['kind'];
    targetId: string;
    state: 'available' | 'inaccessible' | 'replaced' | 'revoked';
    objectVersion: string;
    contentDigest: string;
    recorderUserId: string;
    recorderAuthorityVersion: string;
    recordedAt: string;
  }>;
export type PriorPaidAddressMapping = PriorPaidListRoot &
  Readonly<{
    uploadKey: string;
    uploadFingerprint: string;
    importRowId: string;
    memberUserId: string;
    addressConfirmationVersion: string;
    approvedSourceVersion: string;
    canonicalizationVersion: string;
    confirmerUserId: string;
    confirmedAt: string;
    withdrawn: boolean;
  }>;
export type PriorPaidAgreementVersion = Readonly<{
  tenantId: string;
  legalEntityId: string;
  sponsorId: string;
  termId: string;
  contractYearId: string;
  agreementVersionId: string;
  revision: number;
  digest: string;
  approverUserId: string;
  decisionId: string;
  decidedAt: string;
  startsOn: string;
  endsBefore: string;
  signed: boolean;
  approved: boolean;
  withdrawn: boolean;
}>;
export type PriorPaidFinanceVersion = PriorPaidRowSubject &
  Readonly<{
    financeVerificationId: string;
    financeRevision: 1;
  }>;
export type PriorPaidApprovedRowVersion = PriorPaidFinanceVersion &
  Readonly<{
    listRevision: 1;
    rowRevision: 1;
    agreementVersionId: string | null;
  }>;
export type PriorPaidCommandIdentity = Readonly<{
  idempotencyKey: string;
  payloadDigest: string;
}>;
export type PriorPaidCommandRefusal =
  | 'invalid'
  | 'forbidden'
  | 'proof_unavailable'
  | 'proof_mismatch'
  | 'mapping_unavailable'
  | 'agreement_unavailable'
  | 'expired'
  | 'conflict'
  | 'terminal'
  | 'isolation_required';
export type PriorPaidCommandResult =
  | Readonly<{ ok: false; code: PriorPaidCommandRefusal }>
  | Readonly<{
      ok: true;
      commandId: string;
      status: 'pending' | 'verified' | 'approved' | 'rejected' | 'revoked';
      versionId: string;
    }>;

declare const transaction: unique symbol;
/** Opaque port contract, deliberately without a production implementation or export. */
export interface PriorPaidTransaction {
  readonly [transaction]: true;
}
export type PriorPaidCommandContext = Readonly<{
  tx: PriorPaidTransaction;
  authority: TenantAuthority;
  principal: PriorPaidPrincipal;
  command: PriorPaidCommandIdentity;
}>;
export type PriorPaidReceipt = Readonly<{
  tenantId: string;
  uploadKey: string;
  uploadFingerprint: string;
  uploadListCount: number;
  roots: readonly PriorPaidListRoot[];
  canonicalizationVersion: string;
}>;
export type PriorPaidReason =
  'approval_withdrawn' | 'proof_withdrawn' | 'member_binding_invalid' | 'source_rejected';
export type PriorPaidBindingInvalidationEvidence = Readonly<{
  reason: 'member_binding_invalid';
  sourceVersionHandle: string;
}>;
export interface PriorPaidCommandPort {
  submitPriorPaidListInTx(
    context: PriorPaidCommandContext,
    receiptHandle: string
  ): Promise<PriorPaidCommandResult>;
  verifyPriorPaidRowProofInTx(
    context: PriorPaidCommandContext,
    subject: PriorPaidRowSubject,
    sourceVersionHandle: string
  ): Promise<PriorPaidCommandResult>;
  approvePriorPaidListInTx(
    context: PriorPaidCommandContext,
    receipt: PriorPaidReceipt
  ): Promise<PriorPaidCommandResult>;
  rejectPriorPaidListInTx(
    context: PriorPaidCommandContext,
    receipt: PriorPaidReceipt,
    reason: PriorPaidReason
  ): Promise<PriorPaidCommandResult>;
  revokePriorPaidListApprovalInTx(
    context: PriorPaidCommandContext,
    root: PriorPaidListRoot,
    reason: PriorPaidReason
  ): Promise<PriorPaidCommandResult>;
  invalidatePriorPaidRowProofInTx(
    context: PriorPaidCommandContext,
    version: PriorPaidFinanceVersion,
    reason: PriorPaidReason
  ): Promise<PriorPaidCommandResult>;
  invalidatePriorPaidRowBindingInTx(
    context: PriorPaidCommandContext,
    version: PriorPaidApprovedRowVersion,
    evidence: PriorPaidBindingInvalidationEvidence
  ): Promise<PriorPaidCommandResult>;
}
