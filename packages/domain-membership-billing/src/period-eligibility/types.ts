import type { TenantTransaction } from '@interdomestik/database';

export type PeriodKind = 'individual' | 'company' | 'imported';
export type EvidenceIdentity = Readonly<{
  tenantId: string;
  memberId: string;
  legalEntityId: string;
  sourceRootId: string;
  sourceVersion: string;
}>;
export type IndividualEvidence = EvidenceIdentity &
  Readonly<{
    kind: 'individual';
    saleId: string;
    paymentSaleId: string;
    amountMinor: string;
    paymentAmountMinor: string;
    currency: string;
    paymentCurrency: string;
    channel: 'cash' | 'card' | 'transfer';
    verified: boolean;
    recorderId: string;
    verifierId: string | null;
    adapterApplied: boolean;
    staffReferenceVerified: boolean;
    paymentReused: boolean;
    buyerBound: boolean;
  }>;
export type CompanyEvidence = EvidenceIdentity &
  Readonly<{
    kind: 'company';
    contractYearId: string;
    paymentContractYearId: string;
    listContractYearId: string;
    seatContractYearId: string;
    paymentVerified: boolean;
    invoiceMatched: boolean;
    listApproved: boolean;
    listVerified: boolean;
    seatInCapacity: boolean;
    memberBound: boolean;
  }>;
export type ImportedEvidence = EvidenceIdentity &
  Readonly<{
    kind: 'imported';
    importRowId: string;
    proofRowId: string;
    decisionRowId: string;
    decisionApproved: boolean;
    listApproved: boolean;
    memberVerified: boolean;
    evidenceVerified: boolean;
    evidenceRef: string;
    sourcePaidThrough: string;
    origin: 'prior_paid_individual' | 'prior_paid_company';
  }>;
export type PeriodEvidence = IndividualEvidence | CompanyEvidence | ImportedEvidence;
export type PeriodBinding = EvidenceIdentity &
  Readonly<{
    periodId: string;
    kind: PeriodKind;
    startsOn: string;
    endsBefore: string;
    sourceAvailable: boolean;
    revoked: boolean;
    evidence: PeriodEvidence | null;
  }>;
export type EligiblePeriod = Readonly<{
  periodId: string;
  memberId: string;
  kind: PeriodKind;
  startsOn: string;
  endsBefore: string;
}>;
export type PeriodCursor = Readonly<{ endsBefore: string; periodId: string }>;
export type PeriodQuery = Readonly<{ through: string; limit: number; after?: PeriodCursor }>;
export type PeriodSource = Readonly<{
  list: (
    tx: TenantTransaction,
    tenantId: string,
    query: PeriodQuery
  ) => Promise<readonly PeriodBinding[] | null>;
  read: (
    tx: TenantTransaction,
    tenantId: string,
    periodId: string
  ) => Promise<PeriodBinding | null>;
}>;
export type EligibilityRefusal = Readonly<{
  ok: false;
  code:
    | 'forbidden'
    | 'invalid'
    | 'source_unavailable'
    | 'period_unavailable'
    | 'period_changed'
    | 'isolation_required';
}>;
