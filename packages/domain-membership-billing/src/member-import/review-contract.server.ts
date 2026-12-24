import { z } from 'zod';
import type { FixtureLabel } from './fixture.server';
import { freshnessPattern, intentPattern, type ShownDecision } from './proof.server';
import { id, rejectionReason } from './protocol.server';

// Strict inputs and answers of the review portal. Answers carry facts and codes only: no digest,
// assignment, actor, identity key or evidence reference, and nothing about their presentation.
const target = { entity: id, listId: id };
const retained = { ...target, key: z.uuid(), intent: z.string().regex(intentPattern) };
const page = z.number().int().min(1).max(50);

/** A choice with its controlled reason; an approval has none. */
const withChoice = <S extends z.ZodRawShape>(shape: S) =>
  z.discriminatedUnion('choice', [
    z.strictObject({ ...shape, choice: z.literal('approved') }),
    z.strictObject({ ...shape, choice: z.literal('rejected'), reason: rejectionReason }),
  ]);

export const reviewListSchema = z.strictObject({ pendingPage: page, historyPage: page });
export const reviewSchema = z.union([
  z.strictObject({ mode: z.literal('load'), ...target }),
  withChoice({ mode: z.literal('prepare'), ...target, view: z.string().regex(freshnessPattern) }),
  withChoice({ mode: z.literal('renew'), ...retained }),
]);
export const decideSchema = withChoice({
  ...retained,
  proof: z.string().regex(freshnessPattern),
  confirmed: z.literal(true),
});
export const reviewOutcomeSchema = withChoice(retained);
export type RetainedDecision = z.output<typeof reviewOutcomeSchema>;

export type ReviewItem = Readonly<{
  listId: string;
  entity: string;
  entityName: string;
  label: FixtureLabel;
  version: string;
  rowCount: number;
  submittedAt: string;
  verifiedAt: string;
  decidedAt: string | null;
  current: string;
  /** Only for the original decider under the recorded assignment. */
  own: Readonly<{ recorded: string; reason: string | null }> | null;
}>;
export type ReviewLists = Readonly<{
  /** False without a current decision delegation. */
  assigned: boolean;
  pending: readonly ReviewItem[];
  morePending: boolean;
  history: readonly ReviewItem[];
  moreHistory: boolean;
}>;
export type ReviewEvidence = Readonly<{
  approval: ShownDecision['approval'];
  capacity: number | null;
  rows: readonly Readonly<{ position: number; kind: string | null; through: string | null }>[];
}>;
export type RecordedDecision = Readonly<{
  status: 'recorded';
  listId: string;
  recorded: string;
  current: string;
}>;
type Shown = Readonly<{ item: ReviewItem; evidence: ReviewEvidence; expiresAt: number }>;
export type ImportReview =
  | RecordedDecision
  | Readonly<{ status: 'decided'; item: ReviewItem }>
  | (Shown & Readonly<{ status: 'pending'; view: string }>)
  | (Shown & Readonly<{ status: 'ready'; key: string; intent: string; proof: string }>);

export const evidenceOf = ({ approval, capacity, rows }: ShownDecision): ReviewEvidence => ({
  approval,
  capacity,
  rows: rows.map(({ position, kind, through }) => ({ position, kind, through })),
});
