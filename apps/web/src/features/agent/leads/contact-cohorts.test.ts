import { describe, expect, it } from 'vitest';
import { getContactCohorts } from './contact-cohorts';

function contact(id: string, at: string, status = 'new', convertedUserId: string | null = null) {
  return { id, createdAt: new Date(at), status, convertedUserId };
}

describe('contact cohorts in Skopje', () => {
  it.each([
    ['2027-03-31', '2027-02-28'],
    ['2028-03-31', '2028-02-29'],
    ['2027-05-31', '2027-04-30'],
    ['2027-07-31', '2027-06-30'],
    ['2027-08-31', '2027-07-31'],
    ['2027-04-28', '2027-03-28'],
    ['2027-01-31', '2026-12-31'],
  ])('compares %s through %s in the previous month', (today, prior) => {
    const { periods } = getContactCohorts([], new Date(`${today}T12:00:00Z`));
    expect(periods).toEqual({
      current: { start: `${today.slice(0, 7)}-01`, end: today },
      previous: { start: `${prior.slice(0, 7)}-01`, end: prior },
    });
  });

  it('uses local midnights across daylight saving and excludes the first day outside each span', () => {
    const contacts = [
      contact('previous-first', '2027-02-28T23:00:00Z'),
      contact('previous-last', '2027-03-30T21:59:59.999Z'),
      contact('previous-cutoff', '2027-03-30T22:00:00Z'),
      contact('current-first', '2027-03-31T22:00:00Z'),
      contact('current-last', '2027-04-30T21:59:59.999Z'),
      contact('current-cutoff', '2027-04-30T22:00:00Z'),
    ];
    const { lists } = getContactCohorts(contacts, new Date('2027-04-30T08:00:00Z'));
    expect(lists.current.map(row => row.id)).toEqual(['current-first', 'current-last']);
    expect(lists.previous.map(row => row.id)).toEqual(['previous-first', 'previous-last']);
  });

  it('requires a converted user and keeps waiting and closed inside the current cohort', () => {
    const at = '2027-05-13T12:00:00Z';
    const contacts = [
      contact('actual', at, 'converted', 'member-1'),
      contact('status-only', at, 'converted'),
      contact('waiting', at, 'payment_pending'),
      contact('already-converted', at, 'payment_pending', 'member-2'),
      contact('paid', at, 'paid'),
      ...['lost', 'expired', 'disqualified'].map(status => contact(status, at, status)),
      contact('old-waiting', '2027-04-10T12:00:00Z', 'payment_pending'),
      contact('old-member', '2027-04-12T12:00:00Z', 'converted', 'member-3'),
    ];
    const { lists } = getContactCohorts(contacts, new Date('2027-05-14T12:00:00Z'));
    expect(lists.current).toHaveLength(8);
    expect(lists.currentMembers.map(row => row.id)).toEqual(['actual', 'already-converted']);
    expect(lists.waiting.map(row => row.id)).toEqual(['waiting']);
    expect(lists.closed.map(row => row.id)).toEqual(['lost', 'expired', 'disqualified']);
    expect(lists.previousMembers.map(row => row.id)).toEqual(['old-member']);
  });
});
