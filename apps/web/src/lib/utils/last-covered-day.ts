import { lastCoveredDay } from '@interdomestik/domain-membership-billing/membership-calendar';

import { formatPilotDate, toPilotDateTimeAttribute } from './date';

type MembershipEnd = Parameters<typeof formatPilotDate>[0];

/** The last covered day (YYYY-MM-DD) of a stored, exclusive membership end; null without one. */
export function lastCoveredDayOf(end: MembershipEnd): string | null {
  const instant = toPilotDateTimeAttribute(end);
  return instant ? lastCoveredDay(new Date(instant)) : null;
}

/**
 * The one way a screen shows when a membership, a period or a sponsorship ends: its last covered
 * day. Starts, grace deadlines and all other dates use `formatPilotDate`.
 */
export function formatLastCoveredDay(end: MembershipEnd, locale: string, fallback: string): string {
  return formatPilotDate(lastCoveredDayOf(end), locale, fallback);
}
