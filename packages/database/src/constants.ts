// Shared constants that are safe to import from both server and client code.

export { PROVEN_NOT_ACCEPTED, provesNotAccepted, type ProvenNotAccepted } from './delivery-codes';

export const CLAIM_STATUSES = [
  'draft',
  'submitted',
  'submitted_to_airline',
  'verification',
  'evaluation',
  'negotiation',
  'court',
  'resolved',
  'rejected',
] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_CASE_LIFECYCLE_STATES = [
  'draft',
  'submitted',
  'verification',
  'evaluation',
  'recovery',
  'resolved',
  'rejected',
] as const;

export type ClaimCaseLifecycleState = (typeof CLAIM_CASE_LIFECYCLE_STATES)[number];

export const CLAIM_RECOVERY_LIFECYCLE_STATES = [
  'not_started',
  'submitted_to_airline',
  'negotiation',
  'court',
  'resolved',
  'closed',
] as const;

export type ClaimRecoveryLifecycleState = (typeof CLAIM_RECOVERY_LIFECYCLE_STATES)[number];

export const LEAD_STAGES = [
  'new',
  'contacted',
  'qualified',
  'proposal',
  'negotiation',
  'won',
  'lost',
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];
