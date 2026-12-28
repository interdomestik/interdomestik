import { describe, expect, it } from 'vitest';
import {
  deriveMemberCasePage,
  firstMemberRequests,
  MEMBER_CASE_LIMIT,
  type MemberCaseCandidate,
} from './derive-member-case-page';
import type { ClaimsListV2Filters } from './types';

const scope = { tenantId: 'tenant', userId: 'member', branchId: null, role: 'member' };
function candidate(id: string, fields: Partial<MemberCaseCandidate> = {}): MemberCaseCandidate {
  return { ...scope, id, status: 'evaluation', matchesSearch: true, ...fields };
}
function request(claimId: string, day: number, requestId = claimId) {
  return {
    claimId,
    requestId,
    dueAt: new Date(Date.UTC(2026, 11, day)),
    requestedInformation: claimId,
  };
}

const candidates = [
  candidate('office-newest'),
  candidate('closed', { status: 'resolved' }),
  candidate('draft', { status: 'draft' }),
  candidate('waiting-later'),
  candidate('waiting-sooner-newer'),
  candidate('office-older', { status: 'submitted' }),
  candidate('waiting-sooner-older'),
];
const requests = firstMemberRequests([
  request('closed', 1),
  request('draft', 1),
  request('waiting-sooner-newer', 2, 'a'),
  request('waiting-sooner-older', 2, 'b'),
  request('waiting-later', 4),
  request('waiting-sooner-newer', 5, 'c'),
]);
const ids = (options: Partial<ClaimsListV2Filters> = {}) =>
  deriveMemberCasePage(candidates, requests, { ...scope, ...options }).page.map(
    ({ candidate }) => candidate.id
  );

describe('deriveMemberCasePage', () => {
  it('prioritizes closed and draft, then counts waiting and office before selecting a bucket', () => {
    const result = deriveMemberCasePage(candidates, requests, scope);
    expect(result.memberCounts).toEqual({ all: 7, 'your-turn': 3, office: 2, closed: 1 });
    expect(result.facets).toEqual({ total: 7, matching: 7, active: 5, draft: 1, closed: 1 });
    expect(ids({ memberBucket: 'closed' })).toEqual(['closed']);
    expect(ids({ statusFilter: 'draft' })).toEqual(['draft']);
    expect(ids({ memberBucket: 'office' })).toEqual(['office-newest', 'office-older']);
    expect(ids({ memberBucket: 'your-turn' })).toEqual([
      'waiting-sooner-newer',
      'waiting-sooner-older',
      'waiting-later',
    ]);
    expect(result.page.find(row => row.candidate.id === 'closed')?.request).toBeUndefined();
    expect(result.page.find(row => row.candidate.id === 'draft')?.request).toBeUndefined();
  });

  it('sorts by earliest request deadline, keeping newest-first ties and non-waiting cases', () => {
    expect(ids()).toEqual([
      'waiting-sooner-newer',
      'waiting-sooner-older',
      'waiting-later',
      'office-newest',
      'closed',
      'draft',
      'office-older',
    ]);
    expect(ids({ page: 2, perPage: 2 })).toEqual(['waiting-later', 'office-newest']);
  });

  it('keeps counts on an empty page beyond the end and applies an exact lifecycle status', () => {
    const result = deriveMemberCasePage(candidates, requests, {
      ...scope,
      memberExactStatus: 'submitted',
      page: 2,
      perPage: 1,
    });
    expect(result.page).toEqual([]);
    expect(result.facets.matching).toBe(1);
    expect(result.memberCounts.all).toBe(7);
    expect(ids({ memberExactStatus: 'submitted' })).toEqual(['office-older']);
  });

  it('counts only matching search rows and excludes foreign owners and tenants', () => {
    const result = deriveMemberCasePage(
      [
        candidate('owned'),
        candidate('nonmatch', { matchesSearch: false }),
        candidate('other-member', { userId: 'other' }),
        candidate('other-tenant', { tenantId: 'other' }),
      ],
      firstMemberRequests([
        request('nonmatch', 1),
        request('other-member', 2),
        request('other-tenant', 3),
      ]),
      { ...scope, search: 'windscreen' }
    );
    expect(result.memberCounts).toEqual({ all: 1, 'your-turn': 0, office: 1, closed: 0 });
    expect(result.page.map(({ candidate }) => candidate.id)).toEqual(['owned']);
  });

  it('uses the extra own case only as a cap signal, including for zero matches', () => {
    const window = Array.from({ length: MEMBER_CASE_LIMIT }, (_, i) => candidate(String(i)));
    const overflow = candidate('overflow');
    const pending = firstMemberRequests([request(overflow.id, 1)]);
    expect(deriveMemberCasePage(window, pending, scope).memberCounts.capped).toBeUndefined();
    const capped = deriveMemberCasePage([...window, overflow], pending, scope);
    expect(capped.memberCounts).toEqual({
      all: MEMBER_CASE_LIMIT,
      'your-turn': 0,
      office: MEMBER_CASE_LIMIT,
      closed: 0,
      capped: true,
    });
    expect(capped.page[0]?.candidate.id).toBe('0');
    const waiting = deriveMemberCasePage([...window, overflow], pending, {
      ...scope,
      memberBucket: 'your-turn',
    });
    expect(waiting.facets.matching).toBe(0);
    expect(waiting.page).toEqual([]);
    expect(waiting.memberCounts.capped).toBe(true);
  });
});

it('uses the smallest request ID at a tied deadline on every page and filter', () => {
  const waiting = Array.from({ length: 11 }, (_, i) => candidate(`case-${10 - i}`));
  const pending = firstMemberRequests(
    Array.from({ length: 11 }, (_, i) =>
      request(`case-${i}`, 2, `request-${String(i).padStart(2, '0')}`)
    )
  );
  for (const memberBucket of [undefined, 'your-turn', 'office', 'closed'] as const) {
    for (const page of [1, 2, 3]) {
      const result = deriveMemberCasePage(waiting, pending, { ...scope, memberBucket, page });
      expect(result).toHaveProperty('nextRequest', pending.get('case-0'));
      if (page === 3) expect(result.page).toEqual([]);
      if (page === 1 && !memberBucket) expect(result.page[0]?.candidate.id).toBe('case-0');
    }
  }
});
it('excludes earlier closed and draft requests and returns null when nobody is waiting', () => {
  expect(deriveMemberCasePage(candidates, requests, scope)).toHaveProperty(
    'nextRequest',
    requests.get('waiting-sooner-newer')
  );
  expect(deriveMemberCasePage(candidates.slice(0, 3), requests, scope)).toHaveProperty(
    'nextRequest',
    null
  );
});
it('selects the next request independently of the search match', () => {
  const result = deriveMemberCasePage(
    [candidate('hidden', { matchesSearch: false })],
    firstMemberRequests([request('hidden', 1)]),
    { ...scope, search: 'other' }
  );
  expect(result.page).toEqual([]);
  expect(result).toHaveProperty('nextRequest', request('hidden', 1));
});
