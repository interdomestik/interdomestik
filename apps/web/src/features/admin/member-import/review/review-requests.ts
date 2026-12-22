import {
  decideMemberImport,
  getReviewOutcome,
  listReviewableImports,
  reviewMemberImport,
} from '@/actions/member-import/review';
import { failed, LOST, viewerOf } from '@/components/membership/member-import-answers';
import type {
  Evidence,
  ListAnswer,
  Original,
  Pages,
  ReviewAnswer,
  ReviewItem,
  Target,
} from './review-contract';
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

// The review shows no person, payment reference or file name. Whatever else an answer carries stops
// here and never reaches the state: only the named fields are copied.
const labelOf = (label: ReviewItem['label']): ReviewItem['label'] =>
  label.kind === 'company' ? { kind: label.kind, name: label.name } : { kind: label.kind };
const itemOf = (item: ReviewItem): ReviewItem => ({
  listId: item.listId,
  entity: item.entity,
  entityName: item.entityName,
  label: labelOf(item.label),
  version: item.version,
  rowCount: item.rowCount,
  submittedAt: item.submittedAt,
  verifiedAt: item.verifiedAt,
  decidedAt: item.decidedAt,
  current: item.current,
  own: item.own && { recorded: item.own.recorded, reason: item.own.reason },
});
const evidenceOf = ({ approval, capacity, rows }: Evidence): Evidence => ({
  approval,
  capacity,
  rows: rows.map(({ position, kind, through }) => ({ position, kind, through })),
});
type Effect = Extract<ReviewAnswer, { status: 'recorded' }>['effect'];
const recordedAs = (data: Effect & Readonly<{ viewer: string }>): ReviewAnswer => {
  const { status, listId, recorded, current, viewer } = data;
  return { status, effect: { status, listId, recorded, current }, viewer };
};

export async function readLists(pages: Pages): Promise<ListAnswer> {
  try {
    const data = dataOf(await listReviewableImports(pages));
    if ('status' in data) return data;
    const { assigned, pending, morePending, history, moreHistory, viewer } = data;
    const lists = {
      assigned,
      pending: pending.map(itemOf),
      morePending,
      history: history.map(itemOf),
      moreHistory,
    };
    return { status: 'listed', lists, viewer };
  } catch {
    return LOST;
  }
}

async function review(input: Parameters<typeof reviewMemberImport>[0]): Promise<ReviewAnswer> {
  const data = dataOf(await reviewMemberImport(input));
  switch (data.status) {
    case 'failed':
      return data;
    case 'recorded':
      return recordedAs(data);
    case 'decided':
      return { status: data.status, item: itemOf(data.item), viewer: data.viewer };
    case 'pending': {
      const { status, view, expiresAt, viewer } = data;
      const [item, evidence] = [itemOf(data.item), evidenceOf(data.evidence)];
      return { status, item, evidence, view, expiresAt, viewer };
    }
    case 'ready': {
      const { status, key, intent, proof, expiresAt, viewer } = data;
      const [item, evidence] = [itemOf(data.item), evidenceOf(data.evidence)];
      return { status, item, evidence, key, intent, proof, expiresAt, viewer };
    }
  }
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
  return data.status === 'failed' ? data : recordedAs(data);
}
async function outcome(original: Original): Promise<ReviewAnswer> {
  const data = dataOf(await getReviewOutcome(retained(original)));
  if (data.status === 'recorded') return recordedAs(data);
  return data.status === 'failed' ? data : { status: data.status, viewer: data.viewer };
}
const renew = (original: Original) => review({ mode: 'renew', ...retained(original) });

/** The read-only request that confirms a shown list for the present authority. */
function verify(shown: Shown): Promise<ReviewAnswer> {
  // Recovery always starts with the outcome. A renewal is the person's own next step.
  if (shown.at === 'attempt') return outcome(shown.attempt);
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
