import {
  assessPriorPaidReplay,
  type PreparedPriorPaidReplay,
  type PriorPaidReplayLookup,
} from '@interdomestik/domain-membership-billing/prior-paid-import';
import { describe, expect, it } from 'vitest';

const binding = { uploadKey: 'current-key', scopeWitness: 'current-scope' };
const prepared: PreparedPriorPaidReplay = {
  binding,
  exactFileMac: 'file-mac',
  orderedListMacs: ['content-a', 'content-b'],
};
const occupied = {
  kind: 'occupied-key',
  binding,
  exactFileMac: 'file-mac',
  priorUpload: 'complete-and-admitted',
} as const;

const absent = (contentMac: string) => ({ kind: 'absent', contentMac }) as const;
const admitted = (contentMac: string, position: number) =>
  ({
    kind: 'admitted',
    contentMac,
    priorUpload: 'earlier-upload',
    position,
    listCount: 2,
  }) as const;
const first = admitted('content-a', 1);
const second = admitted('content-b', 2);

function listLookup(
  lists: Extract<PriorPaidReplayLookup, { kind: 'absent-key' }>['lists']
): PriorPaidReplayLookup {
  return { kind: 'absent-key', binding, lists };
}

describe('prior-paid replay assessment', () => {
  it('accepts exact bytes under an occupied key with a whole and currently admitted upload', () => {
    expect(assessPriorPaidReplay(prepared, occupied)).toBe('replay');
  });

  it.each([
    ['uploadKey', ''],
    ['scopeWitness', ' '],
  ] as const)('refuses a blank %s even when both bindings match', (field, value) => {
    const invalidBinding = { ...binding, [field]: value };
    expect(
      assessPriorPaidReplay(
        { ...prepared, binding: invalidBinding },
        { ...occupied, binding: invalidBinding }
      )
    ).toBe('conflict');
  });

  it('refuses changed bytes under an occupied key despite the same business lists', () => {
    const changed = { ...prepared, exactFileMac: 'different-file-mac' };
    expect(assessPriorPaidReplay(changed, occupied)).toBe('conflict');
  });

  it('refuses when the producer could not admit current full scope for the original submitter', () => {
    expect(assessPriorPaidReplay(prepared, { ...occupied, priorUpload: 'refused' })).toBe(
      'conflict'
    );
  });

  it('ignores file changes under a new key when one complete old upload matches all business lists', () => {
    expect(
      assessPriorPaidReplay(
        { ...prepared, exactFileMac: 'changed-file-mac' },
        listLookup([first, second])
      )
    ).toBe('replay');
  });

  it('continues preview only when every list has a proved miss', () => {
    expect(
      assessPriorPaidReplay(prepared, listLookup([absent('content-a'), absent('content-b')]))
    ).toBe('continue-preview');
  });

  it.each([
    ['a mixture of old and new lists', listLookup([first, absent('content-b')])],
    [
      'a hidden or out-of-scope list',
      listLookup([first, { kind: 'refused', contentMac: 'content-b' }]),
    ],
    ['an incomplete lookup', { kind: 'incomplete' }],
    ['two previous uploads', listLookup([first, { ...second, priorUpload: 'another-upload' }])],
    ['an empty prior upload tag', listLookup([first, { ...second, priorUpload: '' }])],
    ['a missing result', listLookup([first])],
    ['an extra result', listLookup([first, second, absent('content-c')])],
    ['a larger previous upload', listLookup([{ ...first, listCount: 3 }, second])],
    ['a duplicate position', listLookup([first, { ...second, position: 1 }])],
    ['a sparse prior position', listLookup([first, { ...second, position: 3 }])],
    ['a reordered result', listLookup([second, first])],
    [
      'a result for a different commitment',
      listLookup([first, { ...second, contentMac: 'content-c' }]),
    ],
  ] satisfies [string, PriorPaidReplayLookup][])('refuses %s', (_case, lookup) => {
    expect(assessPriorPaidReplay(prepared, lookup)).toBe('conflict');
  });

  it('refuses evidence bound to a different key or scope witness', () => {
    expect(
      assessPriorPaidReplay(prepared, { ...occupied, binding: { ...binding, uploadKey: 'other' } })
    ).toBe('conflict');
    const provenAbsent = listLookup([absent('content-a'), absent('content-b')]);
    expect(
      assessPriorPaidReplay(
        { ...prepared, binding: { ...binding, scopeWitness: 'stale' } },
        provenAbsent
      )
    ).toBe('conflict');
  });

  it.each([
    { label: 'empty', orderedListMacs: [] },
    { label: 'duplicate', orderedListMacs: ['content-a', 'content-a'] },
    { label: 'blank tag', orderedListMacs: ['content-a', ' '] },
  ])('refuses a $label candidate vector even with only miss results', ({ orderedListMacs }) => {
    expect(
      assessPriorPaidReplay(
        { ...prepared, orderedListMacs },
        listLookup(orderedListMacs.map(absent))
      )
    ).toBe('conflict');
  });

  it('refuses a sparse list lookup', () => {
    const lists = [first, second];
    delete lists[1];
    expect(assessPriorPaidReplay(prepared, listLookup(lists))).toBe('conflict');
  });

  it('bounds the list count by the existing CSV data-record limit', () => {
    const orderedListMacs = Array.from({ length: 2_001 }, (_, index) => `content-${index}`);
    expect(
      assessPriorPaidReplay(
        { ...prepared, orderedListMacs },
        listLookup(orderedListMacs.map(absent))
      )
    ).toBe('conflict');
    const bounded = orderedListMacs.slice(0, 2_000);
    expect(
      assessPriorPaidReplay(
        { ...prepared, orderedListMacs: bounded },
        listLookup(bounded.map(absent))
      )
    ).toBe('continue-preview');
  });
});
