import type { membershipRenewalNotices } from '@interdomestik/database';

import { isCivilDate } from '../period-eligibility/predicate';
import { isNoticeDue, requireCivilDay } from './notice-day';

export type NoticeSourceRef = Readonly<{ kind: 'period' | 'subscription'; id: string }>;

/**
 * One membership as the planner sees it. Account activation is deliberately not a field: the
 * owner's rule of 22 December 2026 is one notice for every membership, also when the account was
 * never activated.
 */
export type NoticeSource = NoticeSourceRef &
  Readonly<{
    tenantId: string;
    memberUserId: string;
    firstCoveredDay: string;
    /** The paid-through day; both days are civil days in Europe/Skopje. */
    lastCoveredDay: string;
    /** The cover was withdrawn or its list suspended. */
    ended: boolean;
    entityActive: boolean;
  }>;

/** A notice row that already exists, in any state and from any source. */
export type NoticeObligation = Readonly<{
  memberUserId: string;
  lastCoveredDay: string;
  state: (typeof membershipRenewalNotices.$inferSelect)['state'];
}>;

export type PlannedPeriodNotice = Readonly<{
  source: NoticeSourceRef;
  memberUserId: string;
  lastCoveredDay: string;
}>;

/** A source that cannot be judged. It is reported, never dropped in silence. */
export type RejectedNoticeSource = Readonly<{
  source: NoticeSourceRef;
  code: 'wrong_tenant' | 'invalid_days';
}>;

/**
 * A member with an existing notice whose day cannot be read. Which day it holds is unknown, so
 * nothing is planned for this member until the row is corrected.
 */
export type BlockedNoticeMember = Readonly<{
  memberUserId: string;
  code: 'invalid_notice_day';
}>;

export type PeriodNoticePlan = Readonly<{
  planned: readonly PlannedPeriodNotice[];
  rejected: readonly RejectedNoticeSource[];
  blocked: readonly BlockedNoticeMember[];
}>;

type Obligation = Pick<NoticeObligation, 'memberUserId' | 'lastCoveredDay'>;

const obligationKey = ({ memberUserId, lastCoveredDay }: Obligation) =>
  JSON.stringify([memberUserId, lastCoveredDay]);

/**
 * The days that existing notices hold. A day in another format would never match and let a second
 * notice through, so it blocks its member, and only that member.
 */
function readHeldDays(existing: readonly NoticeObligation[]) {
  const held = new Set<string>();
  const blocked = new Set<string>();
  for (const notice of existing) {
    if (notice.state === 'skipped') continue;
    if (isCivilDate(notice.lastCoveredDay)) held.add(obligationKey(notice));
    else blocked.add(notice.memberUserId);
  }
  return { held, blocked };
}

const sourceRef = ({ kind, id }: NoticeSourceRef): NoticeSourceRef => ({ kind, id });

function rejection(source: NoticeSource, tenantId: string): RejectedNoticeSource['code'] | null {
  if (source.tenantId !== tenantId) return 'wrong_tenant';
  const { firstCoveredDay: first, lastCoveredDay: last } = source;
  return isCivilDate(first) && isCivilDate(last) && first <= last ? null : 'invalid_days';
}

/** A period names the obligation before a subscription does, then the lower id: a stable choice. */
function precedes(candidate: NoticeSourceRef, current: NoticeSourceRef): boolean {
  if (candidate.kind !== current.kind) return candidate.kind === 'period';
  return candidate.id < current.id;
}

/**
 * Plans at most one notice per member and last covered day, whatever the number of sources. An
 * existing notice in any state but `skipped` holds its day, also one whose worker was lost after
 * the send was authorized. This is the plan only: the unique index on the same key decides races.
 */
export function planPeriodNotices(
  input: Readonly<{
    tenantId: string;
    today: string;
    sources: readonly NoticeSource[];
    existing: readonly NoticeObligation[];
  }>
): PeriodNoticePlan {
  const today = requireCivilDay(input.today);
  const { held, blocked } = readHeldDays(input.existing);
  const planned = new Map<string, PlannedPeriodNotice>();
  const rejected: RejectedNoticeSource[] = [];

  for (const source of input.sources) {
    const code = rejection(source, input.tenantId);
    if (code) {
      rejected.push({ source: sourceRef(source), code });
      continue;
    }
    const { memberUserId, firstCoveredDay, lastCoveredDay } = source;
    if (source.ended || !source.entityActive || firstCoveredDay > today) continue;
    if (blocked.has(memberUserId)) continue;
    const key = obligationKey(source);
    if (held.has(key) || !isNoticeDue(lastCoveredDay, today)) continue;
    const current = planned.get(key);
    if (current && !precedes(source, current.source)) continue;
    planned.set(key, { source: sourceRef(source), memberUserId, lastCoveredDay });
  }
  return {
    planned: [...planned.values()],
    rejected,
    blocked: [...blocked].map(memberUserId => ({ memberUserId, code: 'invalid_notice_day' })),
  };
}
