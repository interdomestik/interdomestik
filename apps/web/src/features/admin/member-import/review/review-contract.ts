import type {
  getReviewOutcome,
  listReviewableImports,
  reviewMemberImport,
} from '@/actions/member-import/review';
import type { Failed, Viewed } from '@/components/membership/member-import-answers';

// The shapes the review screen exchanges with its four server actions. Types only.

type DataOf<Action extends (...input: never[]) => Promise<unknown>> = NonNullable<
  Extract<Awaited<ReturnType<Action>>, { success: true }>['data']
>;
type Review = DataOf<typeof reviewMemberImport>;
type Pending = Extract<Review, { status: 'pending' }>;

export type ReviewLists = Omit<DataOf<typeof listReviewableImports>, 'viewer'>;
export type ReviewItem = ReviewLists['pending'][number];
export type Evidence = Pending['evidence'];
type Recorded = Omit<Extract<DataOf<typeof getReviewOutcome>, { status: 'recorded' }>, 'viewer'>;

/** The controlled reasons of Billing. A test compares the two lists. */
export const REASONS = ['proof_invalid', 'agreement_ended', 'duplicate'] as const;
export type Reason = (typeof REASONS)[number];
export type Choice = 'approved' | 'rejected';
export type Decision =
  Readonly<{ choice: 'approved' }> | Readonly<{ choice: 'rejected'; reason: Reason }>;
export type Pages = Readonly<{ pendingPage: number; historyPage: number }>;
export type Target = Readonly<Pick<ReviewItem, 'entity' | 'listId'>>;

/** The original request, unchanged by every outcome check, renewal and repeated confirmation. */
export type Original = Readonly<{
  target: Target;
  decision: Decision;
  key: string;
  intent: string;
}>;

export type ListAnswer = Failed | (Viewed & Readonly<{ status: 'listed'; lists: ReviewLists }>);
export type ReviewAnswer =
  | Failed
  | (Viewed & Readonly<{ status: 'unknown' }>)
  /** The exact receipt of this request. */
  | (Viewed & Readonly<{ status: 'recorded'; effect: Recorded }>)
  /**
   * The list has a decision. The answer never says whose: `item.own` is null here in every case, and
   * the actor's own receipt comes only with the lists.
   */
  | (Viewed & Readonly<{ status: 'decided'; item: ReviewItem }>)
  | (Viewed &
      Readonly<{
        status: 'pending';
        item: ReviewItem;
        evidence: Evidence;
        view: string;
        expiresAt: number;
      }>)
  | (Viewed &
      Readonly<{
        status: 'ready';
        item: ReviewItem;
        /** The decision this answer is about, added by the request layer from the request itself. */
        decision: Decision;
        evidence: Evidence;
        key: string;
        intent: string;
        proof: string;
        expiresAt: number;
      }>);
