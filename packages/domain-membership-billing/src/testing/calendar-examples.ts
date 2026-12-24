/**
 * The one table of worked examples for the membership calendar. The writer, both notice planners,
 * the mail and every screen run it, so they cannot name different days. For tests only.
 */
export type MembershipYearExample = Readonly<{
  name: string;
  /** The instant of the sale. */
  soldAt: string;
  firstDay: string;
  lastDay: string;
  noticeDay: string;
  /** The stored exclusive end: Skopje midnight after the last covered day. */
  end: string;
}>;

type Row = readonly [string, string, string, string, string, string];

const rows: readonly Row[] = [
  // name, sold at, first day, last covered day, notice day, exclusive end
  [
    '29 January',
    '2027-01-29T09:00Z',
    '2027-01-29',
    '2028-01-28',
    '2027-12-28',
    '2028-01-28T23:00Z',
  ],
  [
    '30 January',
    '2027-01-30T09:00Z',
    '2027-01-30',
    '2028-01-29',
    '2027-12-29',
    '2028-01-29T23:00Z',
  ],
  [
    '31 January',
    '2027-01-31T09:00Z',
    '2027-01-31',
    '2028-01-30',
    '2027-12-30',
    '2028-01-30T23:00Z',
  ],
  [
    '28 February',
    '2027-02-28T09:00Z',
    '2027-02-28',
    '2028-02-27',
    '2028-01-27',
    '2028-02-27T23:00Z',
  ],
  [
    '29 February',
    '2028-02-29T11:00Z',
    '2028-02-29',
    '2029-02-27',
    '2029-01-27',
    '2029-02-27T23:00Z',
  ],
  ['1 March', '2027-03-01T09:00Z', '2027-03-01', '2028-02-29', '2028-01-29', '2028-02-29T23:00Z'],
  ['31 August', '2027-08-31T09:00Z', '2027-08-31', '2028-08-30', '2028-07-30', '2028-08-30T22:00Z'],
  [
    '1 September',
    '2027-09-01T09:00Z',
    '2027-09-01',
    '2028-08-31',
    '2028-07-31',
    '2028-08-31T22:00Z',
  ],
  ['1 April', '2027-04-01T09:00Z', '2027-04-01', '2028-03-31', '2028-02-29', '2028-03-31T22:00Z'],
  [
    'the last second of a Skopje day',
    '2027-01-31T22:59:59Z',
    '2027-01-31',
    '2028-01-30',
    '2027-12-30',
    '2028-01-30T23:00Z',
  ],
  [
    'the first second of a Skopje day',
    '2027-01-31T23:00:00Z',
    '2027-02-01',
    '2028-01-31',
    '2027-12-31',
    '2028-01-31T23:00Z',
  ],
  [
    'winter time at the sale, the clock changes on the anniversary',
    '2026-03-28T22:00Z',
    '2026-03-28',
    '2027-03-27',
    '2027-02-27',
    '2027-03-27T23:00Z',
  ],
  [
    'summer time at the sale, winter time at the end',
    '2029-03-25T22:30Z',
    '2029-03-26',
    '2030-03-25',
    '2030-02-25',
    '2030-03-25T23:00Z',
  ],
  [
    'winter time at the sale, summer time at the end',
    '2026-10-25T22:30Z',
    '2026-10-25',
    '2027-10-24',
    '2027-09-24',
    '2027-10-24T22:00Z',
  ],
];

export const MEMBERSHIP_YEAR_EXAMPLES: readonly MembershipYearExample[] = rows.map(
  ([name, soldAt, firstDay, lastDay, noticeDay, end]) => ({
    name,
    soldAt,
    firstDay,
    lastDay,
    noticeDay,
    end,
  })
);
