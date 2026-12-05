import { describe, expect, it } from 'vitest';
import {
  classifyCrossSourcePreview,
  type ComparisonEvidence,
  type CurrentRow,
} from './cross-source-preview';
import type { PreparedPriorPaidReplay, PriorPaidReplayLookup } from './replay-assessment';

const replay: PreparedPriorPaidReplay = {
  binding: { uploadKey: 'upload', scopeWitness: 'tenant:company:actor' },
  exactFileMac: 'fixture-file-mac',
  orderedListMacs: ['list-a', 'list-b'],
};
const observation = 'observation-1';
const plan = { replay, observation };
const newLookup: PriorPaidReplayLookup = {
  kind: 'absent-key',
  binding: replay.binding,
  lists: replay.orderedListMacs.map(contentMac => ({ kind: 'absent', contentMac })),
};
const clearEvidence = (): ComparisonEvidence => ({
  replay,
  observation,
  sources: [
    { key: 'prior-import', reservations: [] },
    { key: 'active', reservations: [] },
  ],
  capacity: [],
});
const spelling = (email = 'mira@example.test') => ({
  firstName: 'Mira',
  lastName: 'Áli',
  email,
});
const broker = (line: number, override: Partial<CurrentRow> = {}): CurrentRow => ({
  line,
  companyYear: null,
  memberKey: null,
  mailboxKey: `mail-${line}`,
  spelling: spelling(),
  ...override,
});
const evaluate = (
  rows: readonly CurrentRow[],
  evidence = clearEvidence(),
  lookup = newLookup,
  replayObservation = observation,
  overrides: Partial<Parameters<typeof classifyCrossSourcePreview>[0]> = {}
) => {
  const observedCount = (key: string) =>
    evidence.sources.find(source => source.key === key)?.reservations.length ?? 0;
  return classifyCrossSourcePreview(
    {
      ...plan,
      rows,
      parsedRows: rows.map(row => ({ line: row.line, ...row.spelling })),
      sourcePopulation: ['active', 'prior-import'].map(key => ({
        key,
        reservationCount: observedCount(key),
      })),
      ...overrides,
    },
    { lookup, observation: replayObservation },
    evidence
  );
};

describe('cross-source prior-paid preview', () => {
  it('reports both current physical lines sharing a member with different mailboxes', () => {
    expect(
      evaluate([broker(618, { memberKey: 'same' }), broker(23, { memberKey: 'same' })])
    ).toEqual({
      kind: 'refused',
      findings: [
        { line: 23, code: 'IDENTITY_ALREADY_RESERVED' },
        { line: 618, code: 'IDENTITY_ALREADY_RESERVED' },
      ],
    });
    expect(evaluate([broker(23, { memberKey: 'mail-618' }), broker(618)])).toEqual({
      kind: 'clear',
    });
  });

  it('refuses incomplete row and reservation populations even when commitments match', () => {
    const rows = [broker(23), broker(618)];
    const parsedRows = rows.map(row => ({ line: row.line, ...row.spelling }));
    const unavailable = { kind: 'refused', code: 'EVIDENCE_UNAVAILABLE' };
    expect(evaluate([rows[0]], clearEvidence(), newLookup, observation, { parsedRows })).toEqual(
      unavailable
    );
    expect(
      evaluate(rows, clearEvidence(), newLookup, observation, {
        parsedRows: [parsedRows[0], { ...parsedRows[1], email: 'other@example.test' }],
      })
    ).toEqual(unavailable);
    expect(
      evaluate(rows, clearEvidence(), newLookup, observation, {
        sourcePopulation: [
          { key: 'active', reservationCount: 1 },
          { key: 'prior-import', reservationCount: 0 },
        ],
      })
    ).toEqual(unavailable);
  });

  it('returns unrelated spelling signals alongside a hard refusal only on the relevant current lines', () => {
    const evidence = clearEvidence();
    const peer = {
      mailboxKey: 'mail-23',
      memberKey: null,
      spelling: spelling('mria@example.test'),
    };
    expect(
      evaluate([broker(23), broker(618)], {
        ...evidence,
        sources: [{ ...evidence.sources[0], reservations: [peer] }, evidence.sources[1]],
      })
    ).toEqual({
      kind: 'refused',
      findings: [
        { line: 23, code: 'IDENTITY_ALREADY_RESERVED' },
        { line: 618, code: 'SPELLING_REVIEW' },
      ],
    });
  });

  it('returns the same exact refusal for peers regardless of which covered source owns it', () => {
    const peer = {
      mailboxKey: 'mail-23',
      memberKey: null,
      spelling: spelling('mria@example.test'),
    };
    const evidence = clearEvidence();
    const compare = (source: string) =>
      evaluate([broker(23)], {
        ...evidence,
        sources: evidence.sources.map(s => ({
          ...s,
          reservations: s.key === source ? [peer] : [],
        })),
      });
    expect(compare('prior-import')).toStrictEqual(compare('active'));
    expect(compare('prior-import')).toStrictEqual({
      kind: 'refused',
      findings: [{ line: 23, code: 'IDENTITY_ALREADY_RESERVED' }],
    });
  });

  it('treats an adjacent transposition and canonically equivalent names as review only', () => {
    const evidence = clearEvidence();
    const peer = {
      mailboxKey: 'unrelated-mail',
      memberKey: null,
      spelling: { ...spelling('mria@example.test'), lastName: 'A\u0301li' },
    };
    expect(
      evaluate([broker(23)], {
        ...evidence,
        sources: [{ ...evidence.sources[0], reservations: [peer] }, evidence.sources[1]],
      })
    ).toEqual({ kind: 'review', findings: [{ line: 23, code: 'SPELLING_REVIEW' }] });
  });

  it('returns an empty plan only for a full replay and blocks a mixed replay', () => {
    const lists = replay.orderedListMacs.map((contentMac, index) => ({
      kind: 'admitted' as const,
      contentMac,
      priorUpload: 'old-upload',
      position: index + 1,
      listCount: 2,
    }));
    const admitted = { kind: 'absent-key' as const, binding: replay.binding, lists };
    expect(evaluate([broker(23), broker(618)], clearEvidence(), admitted)).toEqual({
      kind: 'replay',
      writes: [],
    });
    expect(
      evaluate([broker(23)], clearEvidence(), {
        ...admitted,
        lists: [lists[0], { kind: 'absent', contentMac: lists[1].contentMac }],
      })
    ).toEqual({ kind: 'refused', code: 'REPLAY_CONFLICT' });
  });

  it('blocks incomplete scope, replay observation drift and file/list commitment drift', () => {
    const evidence = clearEvidence();
    const invalid = [
      evaluate([broker(23)], { ...evidence, sources: evidence.sources.slice(0, 1) }),
      evaluate([broker(23)], { ...evidence, sources: [evidence.sources[0], evidence.sources[0]] }),
      evaluate([broker(23)], evidence, newLookup, 'other-observation'),
      evaluate([broker(23)], { ...evidence, replay: { ...replay, exactFileMac: 'other' } }),
      evaluate([broker(23)], {
        ...evidence,
        replay: { ...replay, orderedListMacs: ['list-b', 'list-a'] },
      }),
      evaluate([broker(23)], {
        ...evidence,
        replay: { ...replay, binding: { ...replay.binding, scopeWitness: 'other' } },
      }),
    ];
    expect(invalid).toEqual(invalid.map(() => ({ kind: 'refused', code: 'EVIDENCE_UNAVAILABLE' })));
  });

  it('counts distinct annual seats including reservations and leaves broker rows out', () => {
    const keys = Array.from({ length: 499 }, (_, i) => `seat-${i}`);
    const capacity = [{ companyYear: 'A/2027', approved: 700, usedSeatKeys: [...keys, keys[0]] }];
    const evidence = { ...clearEvidence(), capacity };
    const one = broker(23, { companyYear: 'A/2027' });
    const two = broker(618, { companyYear: 'A/2027' });
    expect(evaluate([one, broker(700)], evidence)).toEqual({ kind: 'clear' });
    expect(evaluate([one, two, broker(700)], evidence)).toEqual({
      kind: 'refused',
      findings: [
        { line: 23, code: 'COMPANY_CAPACITY_EXCEEDED' },
        { line: 618, code: 'COMPANY_CAPACITY_EXCEEDED' },
      ],
    });
    expect(evaluate([one], { ...evidence, capacity: [{ ...capacity[0], approved: 499 }] })).toEqual(
      {
        kind: 'refused',
        findings: [{ line: 23, code: 'COMPANY_CAPACITY_EXCEEDED' }],
      }
    );
    expect(evaluate([one], clearEvidence())).toEqual({
      kind: 'refused',
      code: 'EVIDENCE_UNAVAILABLE',
    });
    expect(evaluate([one], { ...evidence, capacity: [...capacity, ...capacity] })).toEqual({
      kind: 'refused',
      code: 'EVIDENCE_UNAVAILABLE',
    });
  });

  it('reports a reserved identity on the last physical row of a 500-person company roster', () => {
    const rows = Array.from({ length: 500 }, (_, index) => {
      const line = index + 2;
      return broker(line, {
        companyYear: 'A/2027',
        memberKey: `member-${line}`,
        spelling: {
          firstName: `Member ${line}`,
          lastName: 'Synthetic',
          email: `member-${line}@example.test`,
        },
      });
    });
    const evidence = clearEvidence();
    const capacity = [{ companyYear: 'A/2027', approved: 500, usedSeatKeys: [] }];
    expect(evaluate(rows, { ...evidence, capacity })).toEqual({ kind: 'clear' });

    const sources = [
      evidence.sources[0],
      {
        key: 'active',
        reservations: [{ mailboxKey: 'prior-mailbox', memberKey: 'member-501', spelling: null }],
      },
    ];
    expect(evaluate(rows, { ...evidence, capacity, sources })).toEqual({
      kind: 'refused',
      findings: [{ line: 501, code: 'IDENTITY_ALREADY_RESERVED' }],
    });
  });

  it('refuses oversized peer facts and comparisons before exposing row findings', () => {
    const evidence = clearEvidence();
    const peer = {
      mailboxKey: 'mail-23',
      memberKey: null,
      spelling: spelling('mria@example.test'),
    };
    const withPeers = (count: number) => ({
      ...evidence,
      sources: [
        { ...evidence.sources[0], reservations: Array.from({ length: count }, () => peer) },
        evidence.sources[1],
      ],
    });
    const rows = Array.from({ length: 10 }, (_, index) => broker(index + 23));
    expect(evaluate(rows, withPeers(10_000)).kind).toBe('refused');
    expect(evaluate(rows, withPeers(10_000))).toHaveProperty('findings');
    expect(evaluate(rows, withPeers(10_001))).toEqual({
      kind: 'refused',
      code: 'EVIDENCE_UNAVAILABLE',
    });
    expect(evaluate([...rows, broker(38)], withPeers(10_000))).toEqual({
      kind: 'refused',
      code: 'EVIDENCE_UNAVAILABLE',
    });
  });
});
