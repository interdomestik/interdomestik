import type { DisposableClient } from '../../../../database/src/disposable-client';
import { runSequentially } from '../../../../database/test/in-order';
import {
  addActor,
  grant,
  type ImportSeedBatch,
} from '../../../../database/test/wp18-import.fixture';
import { portalFixture, session, value, type Portal } from './portal-lane.test-support';
import type { ImportReview, ReviewItem } from '../review-contract.server';
import type { ImportReviewPortal } from '../review.server';
import type { StaffImportResult } from '../staff-contract.server';

export type ReviewModule = typeof import('../review.server');
type Choice = { choice: 'approved' } | { choice: 'rejected'; reason: string };
export const APPROVE: Choice = { choice: 'approved' };
export const REJECT: Choice = { choice: 'rejected', reason: 'agreement_ended' };
const PAGES = { pendingPage: 1, historyPage: 1 };
export type Target = { entity: string; listId: string };
type Chosen = { retained: Target & Choice & { key: string; intent: string }; proof: string };
export type ReviewWorld = Awaited<ReturnType<typeof portalFixture>> & {
  partial: string;
  reviewer: (actor: string, sessionId?: string) => ImportReviewPortal;
  submitSheet: (...rows: number[]) => Promise<{ targets: Target[]; uploadKey: string }>;
  submitted: (...rows: number[]) => Promise<Target[]>;
  load: (
    portal: ImportReviewPortal,
    target: Target
  ) => Promise<Extract<ImportReview, { status: 'pending' }>>;
  choose: (
    portal: ImportReviewPortal,
    target: Target,
    choice: Choice,
    view?: string
  ) => Promise<Chosen>;
  lists: (
    portal: ImportReviewPortal
  ) => Promise<{ assigned: boolean; pending: string[]; history: readonly ReviewItem[] }>;
};

/** Two full delegates, one direct-only delegate and one undelegated admin over staff uploads. */
export async function reviewFixture(
  db: DisposableClient,
  staff: Portal,
  module: ReviewModule,
  batch?: ImportSeedBatch
): Promise<ReviewWorld> {
  const { tx = db, write } = batch ?? {};
  const base = await portalFixture(db, staff, batch);
  const { s, fixture, live, as, upload, prepare } = base;
  await runSequentially([s.decider, s.other], async id => {
    await grant(tx, s, id, 'decision', 'broker', undefined, write);
  });
  const partial = await addActor(tx, s, 'tenant_admin', write);
  await grant(tx, s, partial, 'decision', 'direct', undefined, write);
  const reviewer = (actor: string, sessionId = `session-${actor}`) =>
    module.reviewPortal(
      { authority: session(s, actor, 'tenant_admin'), session: sessionId, live },
      fixture
    );
  const submitSheet = async (...rows: number[]) => {
    const portal = as(s.staff);
    const { retained, proof } = await prepare(portal, upload(...rows));
    const { lists } = value(await portal.submit({ ...retained, proof, verified: true }));
    return {
      targets: lists.map(list => ({ entity: s.entity, listId: list.listId })),
      uploadKey: retained.key,
    };
  };
  const submitted = async (...rows: number[]) => (await submitSheet(...rows)).targets;
  const load = async (portal: ImportReviewPortal, target: Target) => {
    const found = value(await portal.review({ mode: 'load', ...target }));
    if (found.status !== 'pending') throw new Error(found.status);
    return found;
  };
  const choose = async (
    portal: ImportReviewPortal,
    target: Target,
    choice: Choice,
    shown?: string
  ) => {
    const view = shown ?? (await load(portal, target)).view;
    const ready = readyOf(await portal.review({ mode: 'prepare', ...target, ...choice, view }));
    const { key, intent, proof } = ready;
    return { retained: { ...target, ...choice, key, intent }, proof };
  };
  const lists = async (portal: ImportReviewPortal) => {
    const { pending, history, assigned } = value(await portal.list(PAGES));
    return { assigned, pending: pending.map(item => item.listId), history };
  };
  return { ...base, partial, reviewer, submitSheet, submitted, load, choose, lists };
}

export function readyOf(result: StaffImportResult<{ status: string }>): {
  key: string;
  intent: string;
  proof: string;
} {
  const found = value(result) as { status: string; key: string; intent: string; proof: string };
  if (found.status !== 'ready') throw new Error(found.status);
  return found;
}
