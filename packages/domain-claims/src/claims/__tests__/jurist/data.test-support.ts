import type postgres from 'postgres';

export const ids = {
  tenant: 'd1-tenant-a',
  branch: 'd1-branch-a',
  away: 'd1-tenant-b',
  jurist: 'd1-jurist-a',
  otherJurist: 'd1-jurist-b',
  first: 'D1-A',
  second: 'D1-B',
  other: 'D1-OTHER',
  unassigned: 'D1-UNASSIGNED',
  draft: 'D1-DRAFT',
  moved: 'D1-MOVED',
  invalid: 'D1-INVALID',
  duplicate: 'D1-DUPLICATE',
  replacement: 'D1-\ufffd',
  emoji: 'D1-😀',
} as const;
export const malformedReferences = [
  '',
  ' D1-BAD',
  'A\n',
  'A\u001f',
  'A'.repeat(129),
  'A\u00a0',
  'A\u1680',
  'A\u2007',
  'A\u2028',
  'A\u202f',
  'A\u205f',
  'A\u3000',
  'A\ufeff',
];
export const phaseTime = '2026-12-06T12:00:00.000Z';
export const sentinels = [
  'D1_PRIVATE_NOTE',
  'D1_PRIVATE_BODY',
  'D1_CONTACT',
  'D1_DOCUMENT',
  'D1_AWAY_BODY',
];

export async function seedJuristCases(
  db: postgres.Sql,
  metadataOverflow: boolean,
  unicodeReferences: boolean
) {
  const unicodeCases = unicodeReferences
    ? [
        ['replacement', ids.replacement],
        ['emoji', ids.emoji],
      ]
    : [];
  const cases = [
    ['a', ids.tenant, null, ids.first, 'submitted', 'not_started'],
    ['b', ids.tenant, ids.tenant, ids.second, 'recovery', 'court'],
    ['c', ids.tenant, null, ids.other, 'evaluation', 'not_started'],
    ['u', ids.tenant, null, ids.unassigned, 'evaluation', 'not_started'],
    ['d', ids.tenant, null, ids.draft, 'draft', 'not_started'],
    ['m', ids.tenant, ids.away, ids.moved, 'evaluation', 'not_started'],
    ['i', ids.tenant, null, ids.invalid, 'unknown', 'unknown'],
    ['x', ids.tenant, null, ids.duplicate, 'evaluation', 'not_started'],
    ['n', ids.tenant, null, null, 'evaluation', 'not_started'],
    ['away-a', ids.away, null, ids.first, 'rejected', 'closed'],
    ['away-only', ids.away, null, 'D1-AWAY', 'evaluation', 'not_started'],
    ...unicodeCases.map(([id, reference]) => [
      id,
      ids.tenant,
      null,
      reference,
      'evaluation',
      'not_started',
    ]),
    ...malformedReferences.map((reference, index) => [
      `malformed-${index}`,
      ids.tenant,
      null,
      reference,
      'evaluation',
      'not_started',
    ]),
  ];
  for (const [id, tenant, access, reference, state, recovery] of cases) {
    await db`insert into d1_cases values (${id},${tenant},${access},${reference},${state},${recovery},
      ${id === 'b' ? null : phaseTime},'D1_PRIVATE_NOTE',${ids.branch})`;
  }
  for (const [index, claim] of [
    'a',
    'b',
    'd',
    'm',
    'i',
    'x',
    'x',
    'n',
    ...malformedReferences.map((_, index) => `malformed-${index}`),
    ...unicodeCases.map(([id]) => id),
  ].entries()) {
    await db`insert into d1_assignments values (${`assigned-${index}`},${ids.tenant},${claim},
      ${ids.jurist},'active',null)`;
  }
  await db`insert into d1_assignments values ('other',${ids.tenant},'c',${ids.otherJurist},'active',null)`;
  await db`insert into d1_assignments values ('away',${ids.away},'away-a',${ids.otherJurist},'active',null)`;
  for (const [sequence, tenant, claim, direction, channel, party] of [
    [1, ids.tenant, 'a', 'outbound', 'email', 'insurer'],
    [2, ids.tenant, 'a', 'inbound', 'post', 'bureau'],
    [3, ids.away, 'away-a', 'inbound', 'phone', 'other'],
  ] as const) {
    await db`insert into d1_correspondence values (${sequence},${tenant},${claim},${direction},
      ${channel},${party},${phaseTime},${tenant === ids.away ? 'D1_AWAY_BODY' : 'D1_PRIVATE_BODY'},
      'D1_CONTACT','D1_DOCUMENT')`;
  }
  if (metadataOverflow)
    await db`insert into d1_correspondence
    select n,${ids.tenant},'a','inbound','other','other',${phaseTime}::timestamptz,'D1_PRIVATE_BODY','D1_CONTACT','D1_DOCUMENT'
    from generate_series(10,120) n`;
}

export async function snapshotJuristRecords(db: postgres.Sql) {
  const [snapshot] = await db`select
    (select jsonb_agg(c order by c.sequence) from d1_correspondence c) as correspondence,
    (select jsonb_agg(a order by a.event) from d1_audit a) as audit`;
  return snapshot;
}
