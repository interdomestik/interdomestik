import {
  addMonths,
  skopjeDate,
  skopjeDayStart,
} from '@interdomestik/domain-membership-billing/membership-calendar';

export const contactCohortFilters = [
  'current',
  'currentMembers',
  'previous',
  'previousMembers',
  'waiting',
  'closed',
] as const;
export type ContactCohortFilter = (typeof contactCohortFilters)[number];

type Contact = { createdAt: Date; convertedUserId: string | null; status: string };
const closedStatuses = new Set(['lost', 'disqualified', 'expired']);

export function getContactCohorts<T extends Contact>(contacts: readonly T[], now: Date) {
  const today = skopjeDate(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const priorDay = (date: string) =>
    addMonths(new Date(`${date}T00:00:00Z`), -1)
      .toISOString()
      .slice(0, 10);
  const previousStart = priorDay(monthStart);
  const previousEnd = priorDay(today);
  const currentFrom = skopjeDayStart(monthStart);
  const currentTo = skopjeDayStart(today, 1);
  const previousFrom = skopjeDayStart(previousStart);
  const previousTo = skopjeDayStart(previousEnd, 1);

  const current = contacts.filter(
    ({ createdAt }) => currentFrom <= createdAt && createdAt < currentTo
  );
  const previous = contacts.filter(
    ({ createdAt }) => previousFrom <= createdAt && createdAt < previousTo
  );
  const becameMember = ({ convertedUserId }: Contact) => convertedUserId !== null;
  return {
    periods: {
      current: { start: monthStart, end: today },
      previous: { start: previousStart, end: previousEnd },
    },
    lists: {
      current,
      currentMembers: current.filter(becameMember),
      previous,
      previousMembers: previous.filter(becameMember),
      waiting: current.filter(lead => lead.status === 'payment_pending' && !becameMember(lead)),
      closed: current.filter(lead => closedStatuses.has(lead.status)),
    } satisfies Record<ContactCohortFilter, T[]>,
  };
}
