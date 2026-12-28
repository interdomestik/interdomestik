// Server-only Billing portal for WP-18 synthetic member imports.
import { registeredFixture } from './fixture.server';

export const hasRegisteredMemberImportFixture = (tenantId: string): boolean =>
  registeredFixture(tenantId) !== null;

export { openStaffImportPortal } from './staff.server';
export type { StaffImportPortal } from './staff.server';
export { openImportReviewPortal } from './review.server';
export type { ImportReviewPortal } from './review.server';
export type {
  ImportReview,
  RecordedDecision,
  ReviewEvidence,
  ReviewItem,
  ReviewLists,
} from './review-contract.server';
export type {
  PortalContext,
  RecordedImport,
  StaffImportFailure,
  StaffImportPreview,
  StaffImportResult,
} from './staff-contract.server';
