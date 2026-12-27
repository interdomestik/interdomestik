import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { beforeEach, expect, vi, type Mock } from 'vitest';

// Shared by the review portal unit tests. Database reads and the S2a command are mocked here; the
// restricted lane proves both.

type Mocked =
  | 'readReview'
  | 'readDecided'
  | 'readRecordedDecision'
  | 'readReviewLists'
  | 'pendingEvidence'
  | 'refreshPopulation'
  | 'execute';
const mocks: Record<Mocked, Mock> = vi.hoisted(() => ({
  readReview: vi.fn(),
  readDecided: vi.fn(),
  readRecordedDecision: vi.fn(),
  readReviewLists: vi.fn(),
  pendingEvidence: vi.fn(),
  refreshPopulation: vi.fn(),
  execute: vi.fn(),
}));
vi.mock('./review-reads.server', () => ({
  readReview: mocks.readReview,
  readDecided: mocks.readDecided,
  readRecordedDecision: mocks.readRecordedDecision,
  pendingEvidence: mocks.pendingEvidence,
  refreshPopulation: mocks.refreshPopulation,
}));
vi.mock('./review-lists.server', () => ({ readReviewLists: mocks.readReviewLists }));
vi.mock('./commands.server', async original => ({
  ...(await original<typeof import('./commands.server')>()),
  executeImport: mocks.execute,
}));

import type { TenantTransaction } from '@interdomestik/database';
import {
  at,
  authorityOf,
  context,
  entity,
  fixture,
  installPortalEnvironment,
} from './portal-unit.test-support';
import type { ShownDecision } from './proof.server';
import { PROOF_LIFETIME_MS } from './proof.server';
import { Refusal, type Decide, type Scope, type SyntheticEvidence } from './protocol.server';
import type { ReviewItem } from './review-contract.server';
import { openImportReviewPortal, type ImportReviewPortal } from './review.server';

export const listId = 'list-1';
export const shown: ShownDecision = {
  listId,
  digest: 'd'.repeat(64),
  assignmentId: 'assignment-secret',
  submitter: fixture.writers[0],
  verifier: fixture.writers[0],
  approval: 'ready',
  capacity: null,
  rows: [
    {
      position: 1,
      alias: 'alias-secret',
      ref: 'ref-secret',
      kind: 'receipt',
      through: '2040-12-31',
    },
  ],
};
export const item: ReviewItem = {
  listId,
  entity,
  entityName: 'Entity',
  label: { kind: 'direct' },
  version: '1',
  rowCount: 1,
  submittedAt: at.toISOString(),
  verifiedAt: at.toISOString(),
  decidedAt: null,
  current: 'pending',
  own: null,
};
export const pending = (patch: Partial<ShownDecision> = {}, now = at) => ({
  status: 'pending',
  item,
  shown: { ...shown, ...patch },
  at: now,
});
export const decided = { status: 'decided', item: { ...item, current: 'rejected' } };
export const effect = { listId, digest: shown.digest, recorded: 'approved', current: 'approved' };
/** The browser answer to a recorded approval. */
export const answer = {
  status: 'recorded',
  listId,
  recorded: 'approved',
  current: 'approved',
  viewer: expect.any(String) as string,
};
export const admin = (userId = 'delegate'): TenantAuthority => authorityOf(userId, 'tenant_admin');
export const portal = (
  session = 'session-a',
  authority: TenantAuthority = admin()
): ImportReviewPortal => openImportReviewPortal(context(session, authority))!;
export const target = { entity, listId };
export const approve = { choice: 'approved' } as const;
export const reject = { choice: 'rejected', reason: 'duplicate' } as const;
export const late = new Date(at.getTime() + PROOF_LIFETIME_MS);

type Choice = typeof approve | typeof reject;
export async function view() {
  const result = await portal().review({ mode: 'load', ...target });
  if (!result.ok || result.value.status !== 'pending') throw new Error('expected pending');
  return result.value;
}
export async function issued(choice: Choice = approve) {
  const { view: token } = await view();
  const result = await portal().review({ mode: 'prepare', ...target, ...choice, view: token });
  if (!result.ok || result.value.status !== 'ready') throw new Error('expected ready');
  const { key, intent, proof } = result.value;
  return { retained: { ...target, ...choice, key, intent }, proof };
}
/** Runs the locked check the way S2a does and answers with its refusal or the requested effect. */
export const locked = (patch: Partial<ShownDecision> = {}, now = at) => {
  mocks.pendingEvidence.mockResolvedValue({ ...shown, ...patch });
  mocks.execute.mockImplementation(async (_authority, provider: SyntheticEvidence, q: Decide) => {
    try {
      await provider.decision!.confirm({} as TenantTransaction, scopeOfCall, now);
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, code: error.code };
      throw error;
    }
    const { listId: id, digest, choice } = q;
    return { ok: true, lists: [{ listId: id, digest, recorded: choice, current: choice }] };
  });
};
let scopeOfCall: Scope;
/** Passes the locked check of the last opened scope. */
export const confirmLocked = (provider: SyntheticEvidence) =>
  provider.decision!.confirm({} as TenantTransaction, scopeOfCall, at);

export function installReviewMocks() {
  installPortalEnvironment();
  beforeEach(() => {
    mocks.readReview.mockImplementation((s: Scope) => {
      scopeOfCall = s;
      return Promise.resolve(pending());
    });
    mocks.readRecordedDecision.mockResolvedValue(null);
    mocks.readDecided.mockResolvedValue(null);
  });
}
export { mocks };
