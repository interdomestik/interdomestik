import {
  parsePriorPaidImportCsv,
  previewPriorPaidImportCsv,
} from '@interdomestik/domain-membership-billing/prior-paid-import';
import { describe, expect, it } from 'vitest';

import { AS_OF, encode, HEADER, record } from './parser.test-support';

function preview(...rows: string[]) {
  return previewPriorPaidImportCsv(encode([HEADER, ...rows].join('\n')), AS_OF);
}

describe('first-file prior-paid import preview', () => {
  it.each([
    ['insertion', 'synth', 'synthe'],
    ['deletion', 'synthe', 'synth'],
    ['substitution', 'synth', 'syxth'],
    ['adjacent transposition', 'synth', 'sytnh'],
  ])('requires row-only review for one %s', (_edit, first, second) => {
    expect(
      preview(
        record({ email: `${first}@example.test` }),
        record({ email: `${second}@example.test` })
      )
    ).toEqual({ kind: 'review-required', lines: [2, 3] });
  });

  it('finds synthetic rows 23/618 and rows 500/501 in the same file', () => {
    const rows = Array.from({ length: 618 }, (_, index) =>
      record({ firstName: `Person${index}`, email: `person${index}@example.test` })
    );
    rows[21] = record({ email: 'review@example.test' });
    rows[616] = record({ email: 'reivew@example.test' });
    rows[498] = record({ firstName: 'Boundary', email: 'border@example.test' });
    rows[499] = record({ firstName: 'Boundary', email: 'bordr@example.test' });
    expect(preview(...rows)).toEqual({ kind: 'review-required', lines: [23, 500, 501, 618] });
  });

  it('uses exact NFC names and the normalized email domain', () => {
    expect(
      preview(
        record({ firstName: 'Jose\u0301', email: 'NAME@EXAMPLE.TEST' }),
        record({ firstName: 'José', email: 'nme@example.test' })
      )
    ).toEqual({ kind: 'review-required', lines: [2, 3] });
  });

  it.each([
    [{ firstName: 'Different', email: 'nme@example.test' }],
    [{ lastName: 'Different', email: 'nme@example.test' }],
    [{ firstName: 'synthetic', email: 'nme@example.test' }],
    [{ email: 'nme@other.test' }],
    [{ email: 'xyz@example.test' }],
    [{ email: 'name+tag@example.test' }],
    [{ email: 'n.a.m.e@example.test' }],
  ])('preserves parsed rows without candidates: %j', override => {
    const bytes = encode(
      [HEADER, record({ email: 'name@example.test' }), record(override)].join('\n')
    );
    expect(previewPriorPaidImportCsv(bytes, AS_OF)).toEqual(parsePriorPaidImportCsv(bytes, AS_OF));
    expect(previewPriorPaidImportCsv(bytes, AS_OF).kind).toBe('parsed');
  });

  it.each([
    '',
    'invalid header',
    [HEADER, record({ email: 'invalid' })].join('\n'),
    [HEADER, record(), record()].join('\n'),
  ])('passes through parser refusals unchanged', csv => {
    const bytes = encode(csv);
    const parsed = parsePriorPaidImportCsv(bytes, AS_OF);
    expect(parsed.kind).not.toBe('parsed');
    expect(previewPriorPaidImportCsv(bytes, AS_OF)).toEqual(parsed);
  });
});
