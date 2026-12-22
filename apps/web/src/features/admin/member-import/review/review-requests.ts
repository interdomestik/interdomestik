import {
  decideMemberImport,
  getReviewOutcome,
  listReviewableImports,
  reviewMemberImport,
} from '@/actions/member-import/review';
import { failed, LOST, viewerOf } from '@/components/membership/member-import-answers';
import type { ListAnswer, Original, Pages, ReviewAnswer, Target } from './review-contract';
import type { ReviewRequest, Shown } from './review-state';

// The four server requests of the review screen. Every answer, also a thrown one, becomes one
// closed value. What it means for the decision is the reducer's.

type Result<T> = Readonly<{ success: true; data?: T } | { success: false; code?: string }>;
/** The data of a success that can be attributed to a session, or the failure it stands for. */
function dataOf<T extends object>(answer: Result<T>) {
  if (!answer.success) return failed(answer.code);
  const viewer = answer.data ? viewerOf(answer.data) : null;
  return answer.data && viewer ? { ...answer.data, viewer } : LOST;
}

export async function readLists(pages: Pages): Promise<ListAnswer> {
  try {
    const data = dataOf(await listReviewableImports(pages));
    if ('status' in data) return data;
    const { viewer, ...lists } = data;
    return { status: 'listed', lists, viewer };
  } catch {
    return LOST;
  }
}

async function review(input: Parameters<typeof reviewMemberImport>[0]): Promise<ReviewAnswer> {
  const data = dataOf(await reviewMemberImport(input));
  if (data.status !== 'recorded') return data;
  const { viewer, ...effect } = data;
  return { status: 'recorded', effect, viewer };
}
const load = (target: Target) => review({ mode: 'load', ...target });

const retained = ({ target, decision, key, intent }: Original) => ({
  ...target,
  ...decision,
  key,
  intent,
});
async function decide(original: Original, proof: string): Promise<ReviewAnswer> {
  const input = { ...retained(original), proof, confirmed: true } as const;
  const data = dataOf(await decideMemberImport(input));
  if (data.status === 'failed') return data;
  const { viewer, ...effect } = data;
  return { status: 'recorded', effect, viewer };
}
async function outcome(original: Original): Promise<ReviewAnswer> {
  const data = dataOf(await getReviewOutcome(retained(original)));
  if (data.status !== 'recorded') return data;
  const { viewer, ...effect } = data;
  return { status: 'recorded', effect, viewer };
}
const renew = (original: Original) => review({ mode: 'renew', ...retained(original) });

/** The read-only request that confirms a shown list for the present authority. */
function verify(shown: Shown): Promise<ReviewAnswer> {
  if (shown.at === 'attempt') return renew(shown.attempt);
  if (shown.at === 'done' && shown.kind === 'recorded') return outcome(shown.origin);
  const { entity, listId } = shown.item;
  return load({ entity, listId });
}

function dispatch(request: ReviewRequest): Promise<ReviewAnswer> {
  switch (request.kind) {
    case 'load':
      return load(request.target);
    case 'prepare': {
      const { target, decision, view } = request;
      return review({ mode: 'prepare', ...target, ...decision, view });
    }
    case 'decide':
      return decide(request.original, request.proof);
    case 'outcome':
      return outcome(request.original);
    case 'renew':
      return renew(request.original);
    case 'verify':
      return verify(request.shown);
  }
}

export async function perform(request: ReviewRequest): Promise<ReviewAnswer> {
  try {
    return await dispatch(request);
  } catch {
    return LOST;
  }
}
