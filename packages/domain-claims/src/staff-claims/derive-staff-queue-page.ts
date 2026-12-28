import type { AssignedClaimAttention, StaffClaimDeadline } from './assigned-claim-attention';
import type {
  StaffQueueDeadline,
  StaffQueueOptions,
  StaffQueuePage,
} from './staff-claims-queue-read';

export const STAFF_QUEUE_LIMIT = 2000;

export type StaffQueueCandidate = {
  id: string;
  title: string | null;
  claimNumber: string | null;
  staffId: string | null;
  matchesText: boolean | null;
};

/** Keep the database's newest-first order and append the first omitted case for the cap check. */
export function joinStaffQueueCandidates<T extends Pick<StaffQueueCandidate, 'staffId'>>(
  newestFirst: T[],
  staffId: string
): T[] {
  if (newestFirst.length <= STAFF_QUEUE_LIMIT) return newestFirst;

  // The bounded read prefers the reader's cases, then unassigned cases, then colleagues' cases.
  let lastColleague = -1;
  let lastUnassigned = -1;
  for (const [index, claim] of newestFirst.entries()) {
    if (claim.staffId === null) lastUnassigned = index;
    else if (claim.staffId !== staffId) lastColleague = index;
  }
  const overflow = lastColleague >= 0 ? lastColleague : lastUnassigned;
  if (overflow < 0) return newestFirst;

  return [
    ...newestFirst.slice(0, overflow),
    ...newestFirst.slice(overflow + 1),
    ...newestFirst.slice(overflow, overflow + 1),
  ];
}

export type StaffQueueAttentionDates = {
  request?: { hasEvidence: boolean; memberDueAt: Date | null; upcomingDueAt: Date | null };
  caseDueAt?: Date | null;
  outboundDueAt?: Date | null;
  outboundUpcomingAt?: Date | null;
};

function queueDeadline(
  claim: Pick<StaffQueueCandidate, 'id' | 'title' | 'claimNumber'>,
  dates: readonly (readonly [Date | null | undefined, StaffClaimDeadline['source']])[],
  notBefore?: Date
): StaffQueueDeadline | null {
  let first: StaffQueueDeadline | null = null;
  for (const [date, source] of dates) {
    if (!date || (notBefore && date < notBefore)) continue;
    const dueAt = date.toISOString();
    if (!first || dueAt < first.dueAt) {
      first = { id: claim.id, title: claim.title, claimNumber: claim.claimNumber, dueAt, source };
    }
  }
  return first;
}

function earlier(first: StaffQueueDeadline | null, second: StaffQueueDeadline | null) {
  if (!first) return second;
  if (!second) return first;
  if (second.dueAt === first.dueAt) return second.id < first.id ? second : first;
  return second.dueAt < first.dueAt ? second : first;
}

export function matchingStaffQueueTasks(
  search: string | undefined,
  labels: StaffQueueOptions['taskLabels']
) {
  const term = search?.trim().toLowerCase();
  return new Set(
    Object.entries(labels ?? {})
      .filter(([, words]) => term && words.some(word => word.toLowerCase().includes(term)))
      .map(([task]) => task)
  );
}

/** Single case decision used by the assigned queue and its case page. */
export function deriveStaffQueueCaseAttention(
  claim: Pick<StaffQueueCandidate, 'id' | 'title' | 'claimNumber'>,
  { request, caseDueAt, outboundDueAt }: StaffQueueAttentionDates,
  now: Date
): { attention: AssignedClaimAttention; earliestDue: StaffQueueDeadline | null; late: boolean } {
  const officeDue = queueDeadline(claim, [
    [caseDueAt, 'case_register'],
    [outboundDueAt, 'correspondence'],
  ]);
  const officeLate = officeDue !== null && officeDue.dueAt < now.toISOString();
  const memberLate = !!request?.memberDueAt && request.memberDueAt < now;
  const nextQueueActor = () => {
    if (officeLate || request?.hasEvidence) {
      return 'staff';
    }
    if (request) {
      return 'member';
    }
    return 'untracked';
  };
  const nextActor = nextQueueActor();
  let task: AssignedClaimAttention['task'];
  if (officeLate) task = 'register';
  else if (request?.hasEvidence) task = 'review';
  else if (memberLate) task = 'contact';
  else if (request) task = 'await';
  else if (officeDue) task = 'register';
  const earliestDue = earlier(
    officeDue,
    queueDeadline(claim, [[request?.memberDueAt, 'member_request']])
  );
  const late = earliestDue !== null && (officeLate || memberLate);
  const deadline = task === 'register' ? officeDue : earliestDue;
  return {
    earliestDue,
    late,
    attention: {
      nextActor,
      task,
      deadline: deadline ? { dueAt: deadline.dueAt, source: deadline.source } : undefined,
      overdueFollowUpDueAt: late ? (deadline?.dueAt ?? null) : null,
      overdueFollowUpSource:
        late && deadline?.source !== 'member_request' ? 'case_register' : undefined,
    },
  };
}

/** The retained candidates arrive newest first, followed by the first omitted case. */
export function deriveStaffQueuePage({
  candidates,
  datesByClaim,
  matchingTasks,
  staffId,
  page,
  view,
  limit,
  now,
}: {
  candidates: readonly StaffQueueCandidate[];
  datesByClaim: ReadonlyMap<string, StaffQueueAttentionDates>;
  matchingTasks: ReadonlySet<string>;
  staffId: string;
  page: number;
  view: StaffQueueOptions['view'];
  limit: number;
  now: Date;
}): Omit<StaffQueuePage, 'claims'> & { pageIds: string[] } {
  const capped = candidates.length > STAFF_QUEUE_LIMIT;
  const assignedCap = candidates[STAFF_QUEUE_LIMIT]?.staffId === staffId ? STAFF_QUEUE_LIMIT : null;
  const counts = { all: 0, office: 0, member: 0, late: 0 };
  const selected: { id: string; attention: AssignedClaimAttention }[] = [];
  let oldestLate: StaffQueueDeadline | null = null;
  let nextDeadline: StaffQueueDeadline | null = null;

  for (const claim of candidates.slice(0, STAFF_QUEUE_LIMIT)) countAndSelectCase(claim);

  function countAndSelectCase(claim: StaffQueueCandidate) {
    const { request, caseDueAt, outboundDueAt, outboundUpcomingAt } =
      (claim.staffId === staffId ? datesByClaim.get(claim.id) : undefined) ?? {};
    const { attention, earliestDue, late } = deriveStaffQueueCaseAttention(
      claim,
      { request, caseDueAt, outboundDueAt },
      now
    );
    const { task, nextActor } = attention;
    const matchesTask = task
      ? matchingTasks.has(task)
      : claim.staffId === null && matchingTasks.has('assign');
    if (!claim.matchesText && !matchesTask) return;

    const group = nextActor === 'member' ? 'member' : 'office';
    counts.all += 1;
    counts[group] += 1;
    if (late) {
      counts.late += 1;
      oldestLate = earlier(oldestLate, earliestDue);
    }
    nextDeadline = earlier(
      nextDeadline,
      queueDeadline(
        claim,
        [
          [caseDueAt, 'case_register'],
          [outboundUpcomingAt, 'correspondence'],
          [request?.upcomingDueAt, 'member_request'],
        ],
        now
      )
    );

    if (view === 'all' || view === group || (view === 'late' && late)) {
      selected.push({ id: claim.id, attention });
    }
  }

  const selectedPage = Math.min(page, Math.max(1, Math.ceil(selected.length / limit)));
  const offset = (selectedPage - 1) * limit;
  const rows = selected.slice(offset, offset + limit);
  return {
    counts,
    capped,
    assignedCap,
    page: selectedPage,
    pageIds: rows.map(row => row.id),
    attention: Object.fromEntries(rows.map(row => [row.id, row.attention])),
    oldestLate: assignedCap ? null : oldestLate,
    nextDeadline: assignedCap ? null : nextDeadline,
  };
}
