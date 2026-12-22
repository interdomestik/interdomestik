import { describe, expect, it, vi } from 'vitest';
import { rejectionReason } from '../../../../../../../packages/domain-membership-billing/src/member-import/protocol.server';

const mocks = vi.hoisted(() => ({ list: vi.fn(), review: vi.fn(), decide: vi.fn() }));
vi.mock('@/actions/member-import/review', () => ({
  listReviewableImports: mocks.list,
  reviewMemberImport: mocks.review,
  decideMemberImport: mocks.decide,
  getReviewOutcome: vi.fn(),
}));

import { REASONS } from './review-contract';
import { deciding } from './review-reducer.test-support';
import { perform, readLists } from './review-requests';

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
    expect(await perform(deciding().request!)).toEqual({ status: 'failed', code: read });
  });

  it('counts a success without a viewer tag, or a thrown error, as no answer', async () => {
    const lost = { status: 'failed', code: 'lost' };
    mocks.decide.mockResolvedValue({ success: true, data: { status: 'recorded' } });
    expect(await perform(deciding().request!)).toEqual(lost);
    mocks.list.mockRejectedValue(new Error('offline'));
    expect(await readLists({ pendingPage: 1, historyPage: 1 })).toEqual(lost);
  });
});
