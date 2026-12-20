import { describe, expect, it } from 'vitest';

import { memberImportTemplate, validateMemberImportTemplate } from './template';

const member = [
  'Éma',
  'Штедра',
  'EMA@example.invalid',
  '+389 70 123 456',
  'mk',
  'company',
  'K-01',
  '2028-02-29',
  '2028-02-29',
  'REF/001',
];
const validate = (csv: string, openingDate = '2028-02-29') =>
  validateMemberImportTemplate(new TextEncoder().encode(csv), openingDate);
const sheet = (...rows: string[]) => memberImportTemplate.csv + rows.join('\r\n');

function rowWith(...edits: [number, string][]) {
  const row = [...member];
  for (const [index, value] of edits) row[index] = value;
  return row.join(',');
}

describe('member import template v1', () => {
  it('locks the header shared by all sources', () => {
    expect(memberImportTemplate.version).toBe(1);
    expect(memberImportTemplate.csv).toBe(
      'first_name,last_name,email,phone,preferred_language,source,company_agreement_reference,start_date,paid_through_date,payment_reference\r\n'
    );
  });

  it('decodes UTF-8 with BOM, quoted names and normalized contact data', () => {
    expect(validate(`\uFEFF${sheet(rowWith([0, '"Éma, \"\"Mia\"\""']))}`)).toEqual({
      ok: true,
      version: 1,
      rows: [
        {
          first_name: 'Éma, "Mia"',
          last_name: 'Штедра',
          email: 'ema@example.invalid',
          phone: '+38970123456',
          preferred_language: 'mk',
          source: 'company',
          company_agreement_reference: 'K-01',
          start_date: '2028-02-29',
          paid_through_date: '2028-02-29',
          payment_reference: 'REF/001',
        },
      ],
    });
  });

  describe.each([
    { name: 'LF', lineEnding: '\n' },
    { name: 'CRLF', lineEnding: '\r\n' },
  ])('physical rows with $name', ({ lineEnding }) => {
    it('accepts a trailing terminator and rejects a trailing blank record', () => {
      const csv = sheet(rowWith([0, '"Éma, ""Mia"""'])).replaceAll('\r\n', lineEnding);

      expect(validate(csv + lineEnding)).toMatchObject({
        ok: true,
        version: 1,
        rows: [{ first_name: 'Éma, "Mia"' }],
      });
      expect(validate(csv + lineEnding + lineEnding)).toStrictEqual({
        ok: false,
        issues: [{ line: 3, code: 'shape' }],
      });
    });

    it('reports both parts of a split quoted field and the following malformed record', () => {
      const csv = sheet(
        rowWith([0, '"Éma,\r\nMia"']),
        'malformed',
        rowWith([2, 'second@example.invalid'])
      ).replaceAll('\r\n', lineEnding);

      expect(validate(csv)).toStrictEqual({
        ok: false,
        issues: [
          { line: 2, code: 'shape' },
          { line: 3, code: 'shape' },
          { line: 4, code: 'shape' },
        ],
      });
    });
  });

  it('accepts direct and broker rows without company fields and preserves leading phone zeroes', () => {
    const result = validate(
      sheet(
        rowWith([3, '070 123 456'], [4, 'sq'], [5, 'direct'], [6, '']),
        rowWith([2, 'second@example.invalid'], [3, ''], [5, 'broker'], [6, ''])
      )
    );
    expect(result).toMatchObject({
      ok: true,
      rows: [
        { phone: '070123456', source: 'direct', preferred_language: 'sq' },
        { phone: '', source: 'broker' },
      ],
    });
  });

  it('reports all erroneous fields on physical rows without returning rejected data', () => {
    const result = validate(
      sheet(
        rowWith([0, '=9+9'], [2, ''], [3, '+1+2'], [4, 'en'], [6, ''], [7, '2027-02-29'], [9, '']),
        rowWith([2, 'not-an-email'], [5, 'direct'], [8, '2027-12-30'])
      )
    );
    expect(result).toEqual({
      ok: false,
      issues: [
        ...[
          'first_name',
          'email',
          'phone',
          'preferred_language',
          'company_agreement_reference',
          'start_date',
          'payment_reference',
        ].map(field => ({ line: 2, code: 'field', field })),
        ...['email', 'company_agreement_reference', 'paid_through_date'].map(field => ({
          line: 3,
          code: 'field',
          field,
        })),
      ],
    });
  });

  it('rejects malformed, empty and over-limit sheets', () => {
    expect(validate('national_id\r\n123')).toEqual({
      ok: false,
      issues: [{ line: 1, code: 'header' }],
    });
    expect(validate(sheet())).toEqual({ ok: false, issues: [{ line: 2, code: 'empty' }] });
    expect(validate(sheet(rowWith([1, '"bad"x'])))).toEqual({
      ok: false,
      issues: [{ line: 2, code: 'shape' }],
    });
    const result = validate(
      sheet(
        ...Array.from({ length: memberImportTemplate.maxRows + 1 }, (_, index) =>
          rowWith([2, `member-${index}@example.invalid`])
        )
      )
    );
    expect(result).toEqual({
      ok: false,
      issues: [{ line: memberImportTemplate.maxRows + 2, code: 'limit' }],
    });
  });

  it('includes the paid-through day and rejects expired cover using the given business date', () => {
    expect(validate(sheet(rowWith()), '2028-02-29').ok).toBe(true);
    expect(validate(sheet(rowWith()), '2028-03-01')).toEqual({
      ok: false,
      issues: [{ line: 2, code: 'expired' }],
    });
  });

  it('reports a normalized email repeated within the same sheet without returning it', () => {
    expect(
      validate(sheet(rowWith(), rowWith([2, ' ema@example.invalid '], [5, 'broker'], [6, ''])))
    ).toEqual({
      ok: false,
      issues: [{ line: 3, code: 'duplicate' }],
    });
  });

  it('reports the physical line of invalid UTF-8', () => {
    const headerBytes = new TextEncoder().encode(memberImportTemplate.csv);
    expect(validateMemberImportTemplate(Uint8Array.of(...headerBytes, 0xff), '2028-02-29')).toEqual(
      {
        ok: false,
        issues: [{ line: 2, code: 'encoding' }],
      }
    );
  });
});
