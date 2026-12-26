import type { ClaimStatus } from '@interdomestik/database/constants';
import type {
  CaseCompanionNextStep,
  MemberSafeRecoveryDecisionSnapshot,
  VaultConsentDisplay,
} from '@interdomestik/domain-claims';
import type { ClaimSlaPhase } from '../policy';
import type { ClaimMemberTrustSummaryDto } from './memberTrustSummary';

export interface ClaimMatterAllowanceDto {
  allowanceTotal: number;
  consumedCount: number;
  remainingCount: number;
  windowStart: Date;
  windowEnd: Date;
}

export type ClaimRecoveryDecisionDto = MemberSafeRecoveryDecisionSnapshot;

export interface ClaimProgressSummaryDto {
  currentStatusLabelKey: string;
  latestUpdateAt: Date;
  latestUpdateLabelKey: string;
  latestUpdateNote: string | null;
  nextStepKey: string;
}

export interface ClaimTrackingDetailDto {
  id: string;
  /** The case number the office uses, as stored; null for a case without one. */
  reference: string | null;
  publicId?: string; // For public link if exists
  title: string;
  status: ClaimStatus;
  slaPhase: ClaimSlaPhase;
  statusLabelKey: string;
  createdAt: Date | null;
  updatedAt: Date | null;
  description: string | null;
  companyName?: string | null;
  category?: string | null;
  amount: string | null;
  currency: string;

  // Relations
  documents: ClaimTrackingDocument[];
  timeline: ClaimTimelineEvent[];

  // Context
  canShare: boolean; // If allowed to generate public link
  progressSummary: ClaimProgressSummaryDto;
  caseCompanionNextStep: CaseCompanionNextStep;
  memberTrustSummary: ClaimMemberTrustSummaryDto;
  matterAllowance?: ClaimMatterAllowanceDto | null;
  recoveryDecision?: ClaimRecoveryDecisionDto | null;
  vaultConsentDisplay: VaultConsentDisplay;
}

export interface ClaimTrackingDocument {
  id: string;
  name: string;
  category: string; // 'evidence' | 'correspondence' etc
  createdAt: Date;
  /** The stored time; null where none is stored. `createdAt` falls back to the time of the read. */
  storedAt: Date | null;
  /** Whether the person who reads the case sent this document. */
  sentByViewer: boolean;
  // No file path returned to client if not needed, or secure url
  fileType: string;
  fileSize: number;
}

export interface ClaimTimelineEvent {
  id: string;
  date: Date;
  statusFrom: string | null;
  statusTo: string;
  labelKey: string; // Translatable key for the event
  note: string | null; // Public safe note
  isPublic: boolean;
}

export interface PublicClaimStatusDto {
  claimId: string; // masked or public ID
  status: ClaimStatus;
  statusLabelKey: string;
  lastUpdatedAt: Date;
  nextStepKey: string; // Generic text about what happens next
}
