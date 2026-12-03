import { parsePriorPaidImportCsv } from '@interdomestik/domain-membership-billing/prior-paid-import';
import { describe, expect, it } from 'vitest';

import { AS_OF, encode, HEADER, parseRows, record } from './parser.test-support';

const refusedRow = (...codes: string[]) => ({
  kind: 'rows-refused',
  refusals: [{ line: 2, codes }],
});

describe('prior-paid CSV field validation', () => {
  it('counts Unicode code points after NFC for both names and preserves valid spelling', () => {
    const firstName = 'E\u0301'.repeat(80);
    const lastName = '😀'.repeat(80);
    expect(parseRows(record({ firstName, lastName }))).toMatchObject({
      kind: 'parsed',
      rows: [{ firstName: 'É'.repeat(80), lastName }],
    });
    expect(parseRows(record({ firstName: firstName + 'a' }))).toEqual(refusedRow('NAME_INVALID'));
    expect(parseRows(record({ lastName: lastName + 'a' }))).toEqual(refusedRow('NAME_INVALID'));
  });

  it.each([
    '=1+1',
    ' +1',
    '" -1"',
    '" @mention"',
    'a\u0000b',
    'a\u007fb',
    'a\u0085b',
    'a\u202Eb',
    'a\u2066b',
    'a\u2028b',
    '\uFEFFSynthetic',
    'name\tend',
  ])('refuses formula-leading or forbidden cell text %j', firstName => {
    expect(parseRows(record({ firstName }))).toEqual(refusedRow('ROW_SHAPE_INVALID'));
  });

  it.each([
    '.fixture@example.test',
    'fixture.@example.test',
    'fix..ture@example.test',
    'fi xture@example.test',
    'fixture@localhost',
    'fixture@example..test',
    'fixture@example.test.',
    'fixture@-example.test',
    'fixture@example-.test',
    'fixture@exam_ple.test',
    'fixture@@example.test',
    'fixture@éxample.test',
    'fixture@K.example.test',
    'é@example.test',
    `${'x'.repeat(65)}@example.test`,
    `fixture@${'x'.repeat(64)}.test`,
  ])('refuses an invalid dot-atom or DNS mailbox %j', email => {
    expect(parseRows(record({ email }))).toEqual(refusedRow('EMAIL_INVALID'));
  });

  it('admits exactly 64 local, 63 label and 254 total ASCII bytes', () => {
    const local = 'x'.repeat(64);
    const label = 'd'.repeat(63);
    const email = `${local}@${label}.${label}.${'t'.repeat(61)}`;
    expect(email).toHaveLength(254);
    expect(parseRows(record({ email }))).toMatchObject({ kind: 'parsed', rows: [{ email }] });
    expect(parseRows(record({ email: email + 't' }))).toEqual(refusedRow('EMAIL_INVALID'));
  });

  it.each(['INDIVIDUAL', 'company', ''])('requires an exact member type %j', memberType => {
    expect(parseRows(record({ memberType }))).toEqual(refusedRow('MEMBER_TYPE_UNSUPPORTED'));
  });

  it.each(['MK', 'SQ', 'en', ''])('requires an exact invitation language %j', language => {
    expect(parseRows(record({ language }))).toEqual(refusedRow('LANGUAGE_UNSUPPORTED'));
  });

  it('requires blank company cells on individual records', () => {
    expect(parseRows(record({ companyCode: '   ', companyName: '""' }))).toMatchObject({
      kind: 'parsed',
      rows: [{ memberType: 'individual', companyCode: null, companyName: null }],
    });
    expect(parseRows(record({ companyCode: '01' }))).toEqual(
      refusedRow('COMPANY_FIELDS_FOR_INDIVIDUAL')
    );
    expect(parseRows(record({ companyName: 'Fixture' }))).toEqual(
      refusedRow('COMPANY_FIELDS_FOR_INDIVIDUAL')
    );
  });

  it.each([{ companyCode: '=1' }, { companyName: '" @synthetic"' }])(
    'reports forbidden individual company content by presence only',
    fields => {
      expect(parseRows(record(fields))).toEqual(
        refusedRow('ROW_SHAPE_INVALID', 'COMPANY_FIELDS_FOR_INDIVIDUAL')
      );
    }
  );

  it.each(['', '"   "'])('refuses a blank collective company name %j', companyName => {
    expect(
      parseRows(record({ memberType: 'collective', companyCode: '001', companyName }))
    ).toEqual(refusedRow('COMPANY_NAME_MISMATCH'));
  });

  it('enforces collective code and name limits', () => {
    const memberType = 'collective';
    const companyCode = '0' + 'a'.repeat(31);
    const companyName = '😀'.repeat(160);
    expect(parseRows(record({ memberType, companyCode, companyName }))).toMatchObject({
      kind: 'parsed',
      rows: [{ companyCode: companyCode.toUpperCase(), companyName }],
    });
    expect(parseRows(record({ memberType, companyName }))).toEqual(
      refusedRow('COMPANY_CODE_REQUIRED')
    );
    expect(parseRows(record({ memberType, companyCode: companyCode + 'a', companyName }))).toEqual(
      refusedRow('COMPANY_NOT_AVAILABLE')
    );
    expect(parseRows(record({ memberType, companyCode: '0K', companyName }))).toEqual(
      refusedRow('COMPANY_NOT_AVAILABLE')
    );
    expect(parseRows(record({ memberType, companyCode, companyName: companyName + 'a' }))).toEqual(
      refusedRow('ROW_SHAPE_INVALID')
    );
  });

  it('refuses absent or out-of-format references and accepts 64 input characters', () => {
    const contractNumber = '0' + 'a'.repeat(63);
    expect(parseRows(record({ contractNumber }))).toMatchObject({
      kind: 'parsed',
      rows: [{ contractNumber }],
    });
    for (const invalid of ['', contractNumber + 'b', 'ABC#012', 'A B', 'é']) {
      expect(parseRows(record({ contractNumber: invalid }))).toEqual(
        refusedRow('CONTRACT_PROOF_INVALID')
      );
    }
  });

  it.each(['0000-01-01', '2100-02-29', '2026-06-31', '2026-6-15', '2026/06/15', ''])(
    'refuses a non-Gregorian or non-exact civil date %j',
    paidUntil => {
      expect(parseRows(record({ paidUntil }))).toEqual(refusedRow('PAID_UNTIL_INVALID'));
    }
  );

  it('compares to the explicit Skopje day, with equality and a leap day admitted', () => {
    const sheet = encode(`${HEADER}\n${record({ paidUntil: '2026-06-14' })}`);
    expect(parsePriorPaidImportCsv(sheet, AS_OF - 1).kind).toBe('parsed');
    expect(parsePriorPaidImportCsv(sheet, AS_OF)).toEqual(refusedRow('PAID_UNTIL_PAST'));
    expect(parseRows(record({ paidUntil: '2026-06-15' })).kind).toBe('parsed');
    expect(parseRows(record({ paidUntil: '2028-02-29' })).kind).toBe('parsed');
  });
});

describe('prior-paid CSV refusal diagnostics', () => {
  it('keeps every independently determinable refusal without returning row values', () => {
    expect(
      parseRows(
        record({
          firstName: '',
          lastName: 'Synthetic-Private-Name',
          email: '',
          memberType: 'third',
          contractNumber: 'private!ref',
          paidUntil: 'not-a-date',
          language: 'wrong',
        }),
        record({ firstName: 'Private-Another', email: 'private@example.test', language: 'wrong' })
      )
    ).toEqual({
      kind: 'rows-refused',
      refusals: [
        {
          line: 2,
          codes: [
            'NAME_INVALID',
            'EMAIL_REQUIRED',
            'MEMBER_TYPE_UNSUPPORTED',
            'CONTRACT_PROOF_INVALID',
            'PAID_UNTIL_INVALID',
            'LANGUAGE_UNSUPPORTED',
          ],
        },
        { line: 3, codes: ['LANGUAGE_UNSUPPORTED'] },
      ],
    });
  });

  it('refuses every occurrence of a canonical mailbox across types even with other faults', () => {
    const email = 'dup.user+1@example.test';
    expect(
      parseRows(
        record({ email: ' DUP.User+1@EXAMPLE.TEST ' }),
        record({
          email,
          memberType: 'collective',
          companyCode: '0001',
          companyName: 'Synthetic Co.',
          lastName: '=forbidden',
          paidUntil: '2026-06-14',
        }),
        record({ email })
      )
    ).toEqual({
      kind: 'rows-refused',
      refusals: [
        { line: 2, codes: ['EMAIL_DUPLICATE_IN_SHEET'] },
        { line: 3, codes: ['ROW_SHAPE_INVALID', 'PAID_UNTIL_PAST', 'EMAIL_DUPLICATE_IN_SHEET'] },
        { line: 4, codes: ['EMAIL_DUPLICATE_IN_SHEET'] },
      ],
    });
  });

  it('preserves mailbox dots and plus tags and allows shared collective references', () => {
    const emails = [
      'fixture.user+tag@example.test',
      'fixtureuser+tag@example.test',
      'fixture.user@example.test',
    ];
    const rows = emails.map(email =>
      record({ email, memberType: 'collective', companyCode: '0001', companyName: 'Synthetic Co.' })
    );
    const result = parseRows(...rows);
    expect(result).toMatchObject({
      kind: 'parsed',
      rows: emails.map(email => ({ email, contractNumber: '000A/01_2-3.4' })),
    });
  });
});
