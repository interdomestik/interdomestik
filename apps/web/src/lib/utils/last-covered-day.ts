import {
  lastCoveredDay,
  skopjeDate,
} from '@interdomestik/domain-membership-billing/membership-calendar';

import { formatPilotDate, toPilotDateTimeAttribute } from './date';

type MembershipEnd = Parameters<typeof formatPilotDate>[0];

/**
 * The last covered day (YYYY-MM-DD) of a stored, exclusive membership end; null without one. A cover
 * that begins and ends within one day has no whole day: its first day is named, never the day before
 * it. So every caller passes the `start`; `null` only for a stored row that has none.
 */
export function lastCoveredDayOf(end: MembershipEnd, start: MembershipEnd): string | null {
  const instant = toPilotDateTimeAttribute(end);
  if (!instant) return null;
  const last = lastCoveredDay(new Date(instant));
  const begin = toPilotDateTimeAttribute(start);
  const first = begin ? skopjeDate(new Date(begin)) : last;
  return first > last ? first : last;
}

/**
 * The one way a screen shows when a membership, a period or a sponsorship ends: its last covered
 * day. Starts, grace deadlines and all other dates use `formatPilotDate`.
 */
export function formatLastCoveredDay(
  end: MembershipEnd,
  locale: string,
  fallback: string,
  start: MembershipEnd
): string {
  return formatPilotDate(lastCoveredDayOf(end, start), locale, fallback);
}
