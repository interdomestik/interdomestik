import type { ClaimStatus } from './claims.core';

export const MEMBER_CASE_FILTERS = ['all', 'your-turn', 'office', 'closed'] as const;
export type MemberCaseFilter = (typeof MEMBER_CASE_FILTERS)[number];
export type MemberCaseCounts = Record<MemberCaseFilter, number> & { capped?: true };

export const MEMBER_STATUS_OPTIONS = {
  draft: 'draft',
  submitted: 'submitted',
  submitted_to_airline: 'submitted_to_airline',
  verification: 'verification',
  evaluation: 'evaluation',
  negotiation: 'negotiation',
  court: 'court',
  resolved: 'resolved',
  rejected: 'rejected',
} as const satisfies { [Status in ClaimStatus]: Status };

export type MemberNextRequest<Deadline = string> = {
  claimId: string;
  requestId: string;
  requestedInformation: string;
  dueAt: Deadline;
};
