import { describe, expect, it } from 'vitest';
import {
  deriveStaffQueuePage,
  joinStaffQueueCandidates,
  matchingStaffQueueTasks,
  STAFF_QUEUE_LIMIT,
  type StaffQueueAttentionDates,
  type StaffQueueCandidate,
} from './derive-staff-queue-page';

const now = new Date('2026-03-15T10:00:00Z');
const past = new Date('2026-03-10T10:00:00Z');
const older = new Date('2026-03-09T10:00:00Z');
const future = new Date('2026-03-16T10:00:00Z');

function candidate(id: string, overrides: Partial<StaffQueueCandidate> = {}): StaffQueueCandidate {
  return { id, title: id, claimNumber: null, staffId: 'staff', matchesText: true, ...overrides };
}

const candidates = [candidate('member'), candidate('office'), candidate('free', { staffId: null })];
const datesByClaim = new Map<string, StaffQueueAttentionDates>([
  ['member', { request: { hasEvidence: false, memberDueAt: past, upcomingDueAt: future } }],
  ['office', { caseDueAt: older, outboundDueAt: older, outboundUpcomingAt: now }],
]);

const defaults = {
  candidates,
  datesByClaim,
  now,
  matchingTasks: new Set<string>(),
  staffId: 'staff',
  limit: 1,
  page: 1,
};

describe('joinStaffQueueCandidates', () => {
  it.each([
    { overflowStaffId: 'colleague', retainedStaffId: null, position: 0 },
    { overflowStaffId: null, retainedStaffId: null, position: 1 },
    { overflowStaffId: 'staff', retainedStaffId: 'staff', position: STAFF_QUEUE_LIMIT },
  ])('fills the window once per case with overflow assigned to $overflowStaffId', params => {
    const retained = [
      candidate('retained', { staffId: params.retainedStaffId }),
      ...Array.from({ length: STAFF_QUEUE_LIMIT - 1 }, (_, index) =>
        candidate(`assigned-${index}`)
      ),
    ];
    const overflow = candidate('overflow', { staffId: params.overflowStaffId });
    const newestFirst = [...retained];
    newestFirst.splice(params.position, 0, overflow);
    const joined = joinStaffQueueCandidates(newestFirst, 'staff');
    expect(joined).toEqual([...retained, overflow]);
    expect(new Set(joined.map(claim => claim.id)).size).toBe(STAFF_QUEUE_LIMIT + 1);
    expect(joinStaffQueueCandidates(retained, 'staff')).toEqual(retained);
  });
});

describe('deriveStaffQueuePage', () => {
  it('counts each case in one group, with a late view across both groups', () => {
    const first = deriveStaffQueuePage({ ...defaults, view: 'late' });
    const second = deriveStaffQueuePage({ ...defaults, view: 'late', page: 2 });
    expect(first.counts).toEqual({ all: 3, office: 2, member: 1, late: 2 });
    expect(second.counts).toEqual(first.counts);
    expect(first.pageIds).toEqual(['member']);
    expect(first.attention.member).toMatchObject({ nextActor: 'member', task: 'contact' });
    expect(second.pageIds).toEqual(['office']);
    expect(second.attention.office).toMatchObject({ nextActor: 'staff', task: 'register' });
    expect(first.oldestLate).toMatchObject({
      id: 'office',
      dueAt: older.toISOString(),
      source: 'case_register',
    });
    expect(first.nextDeadline).toMatchObject({
      id: 'office',
      dueAt: now.toISOString(),
      source: 'correspondence',
    });
  });

  it('searches localized task labels and recomputes the view and deadlines over the matches', () => {
    const result = deriveStaffQueuePage({
      ...defaults,
      candidates: candidates.map(claim => ({ ...claim, matchesText: false })),
      matchingTasks: matchingStaffQueueTasks('  KONTAKTO ', { contact: ['Kontakto anëtarin'] }),
      view: 'member',
      page: 9,
    });
    expect(result.counts).toEqual({ all: 1, office: 0, member: 1, late: 1 });
    expect(result.pageIds).toEqual(['member']);
    expect(result.page).toBe(1);
    expect(result.oldestLate).toMatchObject({ id: 'member', source: 'member_request' });
    expect(result.nextDeadline).toMatchObject({ id: 'member', source: 'member_request' });
  });

  it('keeps an overdue register task ahead of evidence and preserves both deadline sources', () => {
    const result = deriveStaffQueuePage({
      ...defaults,
      candidates: [candidate('mixed')],
      datesByClaim: new Map([
        [
          'mixed',
          {
            request: { hasEvidence: true, memberDueAt: older, upcomingDueAt: future },
            outboundDueAt: past,
            outboundUpcomingAt: future,
            caseDueAt: future,
          },
        ],
      ]),
      view: 'office',
    });
    expect(result.attention.mixed).toMatchObject({
      nextActor: 'staff',
      task: 'register',
      deadline: { dueAt: past.toISOString(), source: 'correspondence' },
    });
    expect(result.oldestLate).toMatchObject({
      dueAt: older.toISOString(),
      source: 'member_request',
    });
    expect(result.nextDeadline).toMatchObject({
      dueAt: future.toISOString(),
      source: 'case_register',
    });
  });

  it.each([2000, 2001])(
    'pages through at most 2000 newest cases when there are %s candidates',
    count => {
      const result = deriveStaffQueuePage({
        ...defaults,
        candidates: Array.from({ length: count }, (_, index) => candidate(`case-${index}`)),
        view: 'all',
        page: 101,
        limit: 20,
      });
      expect(result.capped).toBe(count === 2001);
      expect(result.assignedCap).toBe(count === 2001 ? 2000 : null);
      expect(result.page).toBe(100);
      expect(result.counts).toEqual({ all: 2000, office: 2000, member: 0, late: 0 });
      expect(result.pageIds).toEqual(
        Array.from({ length: 20 }, (_, index) => `case-${1980 + index}`)
      );
    }
  );

  it('keeps the late count exact when only an unassigned candidate is omitted', () => {
    const result = deriveStaffQueuePage({
      ...defaults,
      candidates: [
        ...Array.from({ length: 1999 }, (_, index) =>
          candidate(`free-${index}`, { staffId: null })
        ),
        candidate('office'),
        candidate('omitted', { staffId: null }),
      ],
      view: 'late',
    });
    expect(result.capped).toBe(true);
    expect(result.assignedCap).toBeNull();
    expect(result.counts.late).toBe(1);
    expect(result.oldestLate).toMatchObject({ id: 'office' });
    expect(result.pageIds).toEqual(['office']);
  });

  it.each([{ lateIds: [] }, { lateIds: ['office'] }])(
    'counts only the late cases found among 2001 assigned candidates ($lateIds)',
    ({ lateIds }) => {
      const datesByClaim = new Map<string, StaffQueueAttentionDates>([
        ['upcoming', { caseDueAt: future }],
        ['omitted', { caseDueAt: older }],
      ]);
      for (const id of lateIds) datesByClaim.set(id, { caseDueAt: past });
      const result = deriveStaffQueuePage({
        ...defaults,
        candidates: [
          candidate('office'),
          candidate('upcoming'),
          ...Array.from({ length: STAFF_QUEUE_LIMIT - 2 }, (_, index) =>
            candidate(`assigned-${index}`)
          ),
          candidate('omitted'),
        ],
        datesByClaim,
        view: 'late',
      });
      expect(result.assignedCap).toBe(STAFF_QUEUE_LIMIT);
      expect(result.counts.late).toBe(lateIds.length);
      expect(result.pageIds).toEqual(lateIds);
      expect(result.oldestLate).toBeNull();
      expect(result.nextDeadline).toBeNull();
    }
  );

  it('recognizes an unassigned case in search without returning an attention task', () => {
    const result = deriveStaffQueuePage({
      ...defaults,
      candidates: [candidate('free', { staffId: null, matchesText: false })],
      datesByClaim: new Map([['free', { caseDueAt: past }]]),
      matchingTasks: new Set(['assign']),
      view: 'office',
    });
    expect(result.pageIds).toEqual(['free']);
    expect(result.attention.free).toMatchObject({ task: undefined, deadline: undefined });
    expect(result.counts.late).toBe(0);
  });
});
