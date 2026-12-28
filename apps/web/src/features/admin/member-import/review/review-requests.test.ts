import { describe, expect, it, vi } from 'vitest';
import { rejectionReason } from '../../../../../../../packages/domain-membership-billing/src/member-import/protocol.server';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  review: vi.fn(),
  decide: vi.fn(),
  outcome: vi.fn(),
}));
vi.mock('@/actions/member-import/review', () => ({
  listReviewableImports: mocks.list,
  reviewMemberImport: mocks.review,
  decideMemberImport: mocks.decide,
  getReviewOutcome: mocks.outcome,
}));

import { REASONS } from './review-contract';
import {
  attemptOf,
  deciding,
  evidence,
  item,
  lists,
  lost,
  own,
  preparing,
} from './review-reducer.test-support';
import { perform, readLists } from './review-requests';

const maySend = () => true;

describe('the requests of the review screen', () => {
  it('knows exactly the controlled reasons of Billing', () => {
    expect(REASONS).toEqual(rejectionReason.options);
  });

  it.each([
    ['IMPORT_OUTCOME_UNKNOWN', 'lost'],
    ['RATE_LIMITED', 'lost'],
    [undefined, 'lost'],
    ['IMPORT_CONFLICT', 'conflict'],
    ['UNAUTHORIZED', 'refused'],
  ])('reads a decision answered with %s as %s', async (code, read) => {
    mocks.decide.mockResolvedValue({ success: false, error: 'x', code });
    expect(await perform(deciding().request!, maySend)).toEqual({ status: 'failed', code: read });
  });

  it('keeps no field of a list, its evidence or a receipt that it does not name', async () => {
    const secret = { submitter: 'Vesa Morina', reference: 'REF-9', file: 'list.csv' };
    const shown = {
      ...item(),
      ...secret,
      label: { kind: 'company' as const, name: 'Company', ...secret },
      own: { ...own, ...secret },
    };
    const facts = { ...evidence(), ...secret, rows: [{ ...evidence().rows[0], ...secret }] };
    const success = (data: object) => ({
      success: true,
      data: { viewer: 'A', ...secret, ...data },
    });
    mocks.list.mockResolvedValue(success(lists([shown], [shown])));
    const answers: unknown[] = [await readLists({ pendingPage: 1, historyPage: 1 })];
    const load = {
      id: 1,
      after: 0,
      kind: 'load',
      target: { entity: 'e', listId: 'l' },
      note: null,
    } as const;
    const prepare = preparing().request!;
    const receipt = { status: 'recorded', listId: 'l', recorded: 'rejected', current: 'rejected' };
    for (const data of [
      { status: 'pending', item: shown, evidence: facts, view: 'v', expiresAt: 1 },
      { status: 'ready', item: shown, evidence: facts, key: 'k', intent: 'i', proof: 'p' },
      { status: 'decided', item: shown },
      receipt,
    ]) {
      mocks.review.mockResolvedValueOnce(success(data));
      answers.push(await perform(data.status === 'ready' ? prepare : load, maySend));
    }
    mocks.decide.mockResolvedValue(success(receipt));
    answers.push(await perform(deciding().request!, maySend));
    for (const data of [receipt, { status: 'unknown' }]) {
      mocks.outcome.mockResolvedValueOnce(success(data));
      answers.push(
        await perform({ id: 2, after: 0, kind: 'outcome', sent: attemptOf(lost()).sent }, maySend)
      );
    }
    const kept = JSON.stringify(answers);
    expect(answers).toHaveLength(8);
    expect(kept).not.toContain('"failed"');
    expect(kept).toContain('Company');
    for (const value of Object.values(secret)) expect(kept).not.toContain(value);
  });

  it('counts a success without a viewer tag, or a thrown error, as no answer', async () => {
    const lost = { status: 'failed', code: 'lost' };
    mocks.decide.mockResolvedValue({ success: true, data: { status: 'recorded' } });
    expect(await perform(deciding().request!, maySend)).toEqual(lost);
    mocks.list.mockRejectedValue(new Error('offline'));
    expect(await readLists({ pendingPage: 1, historyPage: 1 })).toEqual(lost);
  });
});
