import { describe, expect, it } from 'vitest';
import { MAX_DATA_RECORDS } from '../prior-paid-import/csv';
import { PRIOR_PAID_CSV_HEADER as HEADER } from './prior-paid-format';
import { previewPriorPaidFormat } from './prior-paid-preview';

const at = new Date('2027-01-01T23:10:00Z');
const valid = 'Given,Family,one@example.test,individual,,,proof-ref,2027-01-02,sq';
const encode = (csv: string) => new TextEncoder().encode(csv);
const preview = (csv: string) => previewPriorPaidFormat(encode(csv), at);

describe('staff nine-column diagnostics', () => {
  it('accepts the exact BOM/CRLF header and paid-through today in Skopje', () => {
    expect(preview(`\uFEFF${HEADER}\r\n${valid}\r\n`)).toEqual({
      ok: true,
      version: 2,
      rowCount: 1,
    });
    expect(preview(`${HEADER}\n${valid.replace('2027-01-02', '2027-01-01')}`)).toEqual({
      ok: false,
      version: 2,
      lines: [{ line: 2, issues: [{ code: 'PAID_UNTIL_PAST', columns: ['paid_until'] }] }],
    });
  });

  it('returns every physical-line issue without names, email, references or other values', () => {
    const csv = [
      HEADER,
      ',Family,one@example.test,individual,private-code,Private Company,proof-ref,2027-01-02,sq',
      valid.replace('one@', 'two@').replace('2027-01-02', 'tomorrow'),
      valid.replace('one@', 'ONE@'),
      'too,few,columns',
    ].join('\r\n');
    expect(preview(csv)).toEqual({
      ok: false,
      version: 2,
      lines: [
        {
          line: 2,
          issues: [
            { code: 'NAME_INVALID', columns: ['first_name', 'last_name'] },
            { code: 'COMPANY_FIELDS_FOR_INDIVIDUAL', columns: ['company_code', 'company_name'] },
            { code: 'EMAIL_DUPLICATE_IN_SHEET', columns: ['email'] },
          ],
        },
        { line: 3, issues: [{ code: 'PAID_UNTIL_INVALID', columns: ['paid_until'] }] },
        { line: 4, issues: [{ code: 'EMAIL_DUPLICATE_IN_SHEET', columns: ['email'] }] },
        { line: 5, issues: [{ code: 'ROW_SHAPE_INVALID', columns: [] }] },
      ],
    });
  });

  it('leaves nonmatching or unreadable headers to the existing validator', () => {
    for (const csv of ['', ` ${HEADER}`, `${HEADER},extra`, HEADER.toUpperCase()]) {
      expect(preview(csv)).toBeNull();
    }
    expect(previewPriorPaidFormat(Uint8Array.of(0xff), at)).toBeNull();
  });

  it('reports whole-file refusals without a row count', () => {
    expect(preview(`${HEADER}\r\n`)).toEqual({ ok: false, version: 2, file: 'FILE_EMPTY' });
    const invalid = Uint8Array.from([...encode(`${HEADER}\n`), 0xff]);
    expect(previewPriorPaidFormat(invalid, at)).toEqual({
      ok: false,
      version: 2,
      file: 'FILE_INVALID',
    });
    const record = valid + '\n';
    for (const csv of [
      `${HEADER}\n${'x'.repeat(1572864)}`,
      `${HEADER}\n${record.repeat(MAX_DATA_RECORDS + 1)}`,
      `${HEADER}\n${'x,'.repeat(MAX_DATA_RECORDS * 9)}x`,
    ]) {
      expect(preview(csv)).toEqual({ ok: false, version: 2, file: 'FILE_LIMIT' });
    }
  });
});
