import { isTenantAuthority, readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { executeImport, openScope } from './commands.server';
import { registeredFixture, type ImportFixture } from './fixture.server';
import {
  issueDecisionIntent,
  issueDecisionProof,
  issueView,
  readDecisionIntent,
  requireDecisionProof,
  requireView,
  type DecisionIntent,
  type ShownDecision,
} from './proof.server';
import { Refusal, requireFact, type DecisionCheck, type Scope } from './protocol.server';
import {
  decideSchema,
  evidenceOf,
  reviewListSchema,
  reviewOutcomeSchema,
  reviewSchema,
  type ImportReview,
  type RecordedDecision,
  type RetainedDecision,
  type ReviewItem,
} from './review-contract.server';
import { reviewProvider, type ReviewFacts } from './review-evidence.server';
import { parse, settled, type PortalContext } from './staff-contract.server';

type ReviewInput = z.output<typeof reviewSchema>;
type Pending = Readonly<{ item: ReviewItem; shown: ShownDecision; at: Date }>;

const choiceOf = (q: RetainedDecision) =>
  q.choice === 'rejected'
    ? ({ choice: q.choice, reason: q.reason } as const)
    : ({ choice: q.choice } as const);
const boundTo = (
  q: Pick<RetainedDecision, 'listId' | 'choice'> & { reason?: string },
  key: string
) => ({
  listId: q.listId,
  choice: q.choice,
  reason: q.reason ?? null,
  key,
});
const recorded = (effect: Omit<RecordedDecision, 'status'>): RecordedDecision => ({
  status: 'recorded',
  listId: effect.listId,
  recorded: effect.recorded,
  current: effect.current,
});

/** An approval needs complete current evidence. A rejection also answers evidence that ended. */
const requireEvidence = (choice: RetainedDecision['choice'], shown: ShownDecision) =>
  requireFact(
    choice === 'rejected' || shown.approval === 'ready',
    shown.approval === 'unavailable' ? 'import_unavailable' : 'conflict'
  );

/** Four delegated operations over one closed fixture. Internal: applications use `portal.ts`. */
export function reviewPortal(context: PortalContext, fixture: ImportFixture) {
  const { authority, session } = context;

  async function open(entity: string) {
    requireFact(session.trim(), 'forbidden');
    requireFact(
      fixture.entities.some(known => known.id === entity),
      'forbidden'
    );
    // Facts belong to one request, so two requests can never read each other's evidence.
    const facts: ReviewFacts = { current: null };
    const provider = reviewProvider(fixture, context.live, facts);
    const { scope } = await openScope(authority, provider, () => ({
      role: 'tenant_admin',
      q: { entity },
    }));
    requireFact(scope.tenant === fixture.tenant, 'forbidden');
    return { s: scope, facts };
  }

  // Load database access only after configuration, input and session checks.
  const reads = () => import('./review-reads.server');

  async function retained(q: RetainedDecision) {
    const { s, facts } = await open(q.entity);
    const intent = readDecisionIntent(s, session, boundTo(q, q.key), q.intent);
    /** An incomplete or failed read proves neither a commit nor a rollback. */
    const exact = async () => {
      const { readRecordedDecision } = await reads();
      const { entity, listId, key } = q;
      try {
        return await readRecordedDecision(
          s,
          fixture,
          { entity, listId, key, ...choiceOf(q) },
          intent
        );
      } catch (error) {
        if (error instanceof Refusal && error.code === 'forbidden') throw error;
        throw new Refusal('unknown');
      }
    };
    /** Looks once more before a negative answer: an overlapping decision may have committed. */
    const orRecorded = async (error: unknown) => {
      const found = await exact();
      if (found) return recorded(found);
      throw error;
    };
    return { s, facts, intent, exact, orRecorded };
  }

  async function read(s: Scope, facts: ReviewFacts, listId: string) {
    const { readReview } = await reads();
    return readReview(s, fixture, facts, listId);
  }

  function ready(
    s: Scope,
    key: string,
    intent: string,
    { item, shown, at }: Pending
  ): ImportReview {
    const evidence = evidenceOf(shown);
    return {
      status: 'ready',
      item,
      evidence,
      key,
      intent,
      ...issueDecisionProof(s, intent, shown, at),
    };
  }

  async function load(q: Extract<ReviewInput, { mode: 'load' }>): Promise<ImportReview> {
    const { s, facts } = await open(q.entity);
    const found = await read(s, facts, q.listId);
    if (found.status === 'decided') return found;
    const { item, shown, at } = found;
    const { proof: view, expiresAt } = issueView(s, session, shown, at);
    return { status: 'pending', item, evidence: evidenceOf(shown), view, expiresAt };
  }

  async function prepare(q: Extract<ReviewInput, { mode: 'prepare' }>): Promise<ImportReview> {
    const { s, facts } = await open(q.entity);
    const found = await read(s, facts, q.listId);
    if (found.status === 'decided') return found;
    requireView(s, session, found.shown, q.view, found.at);
    requireEvidence(q.choice, found.shown);
    const key = randomUUID();
    const intent = issueDecisionIntent(s, session, boundTo(q, key), found.shown);
    return ready(s, key, intent, found);
  }

  async function renew(q: RetainedDecision): Promise<ImportReview> {
    const { s, facts, intent, exact, orRecorded } = await retained(q);
    const found = await exact();
    if (found) return recorded(found);
    try {
      const current = await read(s, facts, q.listId);
      if (current.status === 'decided') {
        // The exact key wins: the list may have been decided by this attempt after the first read.
        const own = await exact();
        return own ? recorded(own) : current;
      }
      requireFact(intent.binds(current.shown));
      requireEvidence(q.choice, current.shown);
      return ready(s, q.key, intent.token, current);
    } catch (error) {
      return orRecorded(error);
    }
  }

  /** The same checks before the attempt and, through `confirm`, at the locked list. */
  function admits(
    s: Scope,
    q: z.output<typeof decideSchema>,
    intent: DecisionIntent,
    shown: ShownDecision,
    at: Date
  ) {
    requireFact(intent.binds(shown));
    requireDecisionProof(s, intent.token, shown, q.proof, at);
    requireEvidence(q.choice, shown);
  }

  async function decide(q: z.output<typeof decideSchema>): Promise<RecordedDecision> {
    const { s, facts, intent, exact, orRecorded } = await retained(q);
    const found = await exact();
    if (found) return recorded(found);

    let digest: string;
    try {
      const current = await read(s, facts, q.listId);
      requireFact(current.status === 'pending');
      admits(s, q, intent, current.shown, current.at);
      digest = current.shown.digest;
    } catch (error) {
      return orRecorded(error);
    }

    const { pendingEvidence, refreshPopulation } = await reads();
    // Until every check at the locked list has passed, this request has written nothing.
    let mayHaveWritten = false;
    const decision: DecisionCheck = {
      async confirm(tx, scope, at) {
        const shown = await pendingEvidence(tx, scope, fixture, facts, q.listId, at);
        admits(scope, q, intent, shown, at);
        mayHaveWritten = true;
      },
      refresh: (tx, scope, at) => refreshPopulation(tx, scope, facts, at),
    };
    const { entity, listId, key } = q;
    const result = await executeImport(
      authority,
      { ...s.provider, decision },
      { operation: 'decide', entity, listId, key, digest, ...choiceOf(q) }
    );
    if (result.ok) return recorded(result.lists[0]);
    return orRecorded(new Refusal(mayHaveWritten ? 'unknown' : result.code));
  }

  return {
    list: (input: unknown) =>
      settled(async () => {
        const pages = parse(reviewListSchema, input);
        const { s } = await open(fixture.entities[0].id);
        const { readReviewLists } = await import('./review-lists.server');
        return readReviewLists(s, fixture, pages);
      }),
    review: (input: unknown) =>
      settled(async () => {
        const q = parse(reviewSchema, input);
        if (q.mode === 'load') return load(q);
        return q.mode === 'prepare' ? prepare(q) : renew(q);
      }),
    decide: (input: unknown) => settled(async () => decide(parse(decideSchema, input))),
    outcome: (input: unknown) =>
      settled(async (): Promise<RecordedDecision | Readonly<{ status: 'unknown' }>> => {
        const { exact } = await retained(parse(reviewOutcomeSchema, input));
        const found = await exact();
        return found ? recorded(found) : { status: 'unknown' };
      }),
  };
}

export type ImportReviewPortal = ReturnType<typeof reviewPortal>;

/** Null for every tenant outside the registered synthetic population. */
export function openImportReviewPortal(context: PortalContext): ImportReviewPortal | null {
  if (!isTenantAuthority(context.authority)) return null;
  const fixture = registeredFixture(readTenantAuthority(context.authority).tenantId);
  return fixture && reviewPortal(context, fixture);
}
