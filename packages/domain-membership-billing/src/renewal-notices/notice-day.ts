import { isCivilDate } from '../period-eligibility/predicate';
import { skopjeDate } from '../port/calendar';
import { addMonths } from '../sponsors/retention-plan';

/** A YYYY-MM-DD day is compared as text; anything else would compare wrongly, so it is refused. */
export function requireCivilDay(value: string): string {
  if (!isCivilDate(value)) throw new RangeError('Expected a calendar date in YYYY-MM-DD');
  return value;
}

/**
 * The day the renewal notice goes out: one calendar month before the last covered day (owner,
 * 22 December 2026). When the month before is shorter, its last day: 29, 30 and 31 March all give
 * the last day of February.
 */
export function noticeDay(lastCoveredDay: string): string {
  const last = new Date(`${requireCivilDay(lastCoveredDay)}T00:00:00.000Z`);
  return addMonths(last, -1).toISOString().slice(0, 10);
}

/**
 * Due from the notice day through the last covered day, both included, so a missed run is made
 * good by the next one. After the last covered day there is nothing left to announce.
 */
export function isNoticeDue(lastCoveredDay: string, today: string): boolean {
  requireCivilDay(today);
  return noticeDay(lastCoveredDay) <= today && today <= lastCoveredDay;
}

/** Reads the time of a real Date of any JavaScript realm; `instanceof` knows only its own realm. */
function requireInstant(value: Date): number {
  let time = Number.NaN;
  try {
    time = Date.prototype.getTime.call(value);
  } catch {
    // Not a Date: refused below with the same error as an invalid one.
  }
  if (!Number.isFinite(time)) throw new RangeError('Expected a valid database time');
  return time;
}

/**
 * The civil day of a run in Europe/Skopje. The instant comes from the database clock. A missing one
 * is refused, because the formatter would silently take the process clock instead.
 */
export function noticeToday(databaseNow: Date): string {
  return skopjeDate(new Date(requireInstant(databaseNow)));
}
