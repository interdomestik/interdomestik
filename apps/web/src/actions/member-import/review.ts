'use server';

import {
  actionFailure,
  defineAction,
  type ActionFailure,
  type ProtectedActionContext,
} from '@/lib/safe-action';
import type {
  ImportReviewPortal,
  StaffImportFailure,
  StaffImportResult,
} from '@interdomestik/domain-membership-billing/member-import/portal';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';
import { openImportReviews } from './synthetic-context.server';

const basis = { kind: 'role', roles: [ROLES.tenant_admin] } as const;
const selector = z.string().min(1).max(255);
const token = z.string().min(1).max(200);
const page = z.number().int().min(1).max(50);
const target = { entity: selector, listId: selector };
// Billing holds the controlled reasons and refuses one on an approval.
const choice = {
  choice: z.enum(['approved', 'rejected']),
  reason: z.string().min(1).max(64).optional(),
};
const retained = { ...target, ...choice, key: token, intent: token };

function refuse(code: StaffImportFailure): ActionFailure {
  // An undelegated, own or unsupported list reads like one that does not exist.
  if (code === 'forbidden') return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
  const codes = {
    invalid: 'VALIDATION_ERROR',
    stale: 'IMPORT_PROOF_STALE',
    conflict: 'IMPORT_CONFLICT',
    unknown: 'IMPORT_OUTCOME_UNKNOWN',
    import_unavailable: 'SERVICE_UNAVAILABLE',
  } as const;
  return actionFailure(codes[code]);
}

async function withReviews<T>(
  ctx: ProtectedActionContext,
  work: (portal: ImportReviewPortal) => Promise<StaffImportResult<T>>
): Promise<T | ActionFailure> {
  const portal = await openImportReviews(ctx);
  if (portal === 'forbidden') return refuse('forbidden');
  if (portal === 'unavailable') return refuse('import_unavailable');
  const result = await work(portal);
  return result.ok ? result.value : refuse(result.code);
}

const list = defineAction({
  name: 'memberImport.reviewList',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  input: z.strictObject({ pendingPage: page, historyPage: page }),
  handler: (input, ctx) => withReviews(ctx, portal => portal.list(input)),
});

// Billing parses the exact fields of each mode; a missing or surplus one is refused there.
const reviewInput = z.strictObject({
  mode: z.enum(['load', 'prepare', 'renew']),
  ...target,
  choice: choice.choice.optional(),
  reason: choice.reason,
  view: token.optional(),
  key: token.optional(),
  intent: token.optional(),
});
const review = defineAction({
  name: 'memberImport.review',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  input: reviewInput,
  handler: (input, ctx) => withReviews(ctx, portal => portal.review(input)),
});

const decideInput = z.strictObject({ ...retained, proof: token, confirmed: z.literal(true) });
const decide = defineAction({
  name: 'memberImport.decide',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  input: decideInput,
  handler: (input, ctx) => withReviews(ctx, portal => portal.decide(input)),
});

const outcomeInput = z.strictObject(retained);
const outcome = defineAction({
  name: 'memberImport.reviewOutcome',
  basis,
  subject: { type: 'none' },
  readOnlySession: true,
  input: outcomeInput,
  handler: (input, ctx) => withReviews(ctx, portal => portal.outcome(input)),
});

/** One page of pending lists and one of decided lists under the actor's live delegations. */
export async function listReviewableImports(input: { pendingPage: number; historyPage: number }) {
  return list(input);
}

/** Read-only: loads evidence, prepares one confirmed choice, or renews the original one. */
export async function reviewMemberImport(input: z.input<typeof reviewInput>) {
  return review(input);
}

/** One approval or controlled rejection. An exact replay returns the recorded receipt. */
export async function decideMemberImport(input: z.input<typeof decideInput>) {
  return decide(input);
}

/** Reconciles the original decision with its recorded receipt; never claims a rollback. */
export async function getReviewOutcome(input: z.input<typeof outcomeInput>) {
  return outcome(input);
}
