import { Buffer } from 'node:buffer';
import { parsePriorPaidImportCsv } from '@interdomestik/domain-membership-billing/prior-paid-import';
import { describe, expect, it } from 'vitest';

import { AS_OF, encode, HEADER, parseRows, record } from './parser.test-support';

describe('prior-paid CSV structure', () => {
  it.each([
    ['\uFEFF', '\r\n', '\r\n'],
    ['', '\n', '\n'],
    ['', '\n', ''],
    ['\uFEFF', '\r\n', ''],
  ])('reads the nine columns with BOM %j, separator %j and terminator %j', (bom, eol, end) => {
    const data = record({
      firstName: '"  E\u0301, ""Fixture""  "',
      lastName: ' Sample  Name ',
      email: '  Fixture.A+tag@Example.TEST  ',
      memberType: ' collective ',
      companyCode: ' 000a_test-1 ',
      companyName: '" Synthetic, S\u030C.A. "',
      contractNumber: ' 000A/01_2-3.4 ',
      paidUntil: ' 2026-06-15 ',
      language: ' sq ',
    });
    expect(parsePriorPaidImportCsv(encode(`${bom}${HEADER}${eol}${data}${end}`), AS_OF)).toEqual({
      kind: 'parsed',
      rows: [
        {
          line: 2,
          firstName: 'É, "Fixture"',
          lastName: 'Sample  Name',
          email: 'fixture.a+tag@example.test',
          memberType: 'collective',
          companyCode: '000A_TEST-1',
          companyName: 'Synthetic, Š.A.',
          contractNumber: '000A/01_2-3.4',
          paidUntil: '2026-06-15',
          language: 'sq',
        },
      ],
    });
  });

  it.each([
    ` ${HEADER}`,
    HEADER.replaceAll(',', ';'),
    HEADER.replace('first_name,last_name', 'last_name,first_name'),
    HEADER.replace('email', 'Email'),
    HEADER.replace('first_name', '"first_name"'),
    HEADER.replace(',language', ''),
    `${HEADER},other`,
    `\uFEFF\uFEFF${HEADER}`,
    'PK\x03\x04',
  ])('refuses a noncanonical header %j', header => {
    expect(parsePriorPaidImportCsv(encode(`${header}\n${record()}`), AS_OF)).toEqual({
      kind: 'file-refused',
      refusal: { code: 'FILE_INVALID', line: 1 },
    });
  });

  it('refuses empty and header-only files', () => {
    expect(parsePriorPaidImportCsv(encode(''), AS_OF)).toEqual({
      kind: 'file-refused',
      refusal: { code: 'FILE_INVALID' },
    });
    for (const terminator of ['', '\n', '\r\n']) {
      expect(parsePriorPaidImportCsv(encode(HEADER + terminator), AS_OF)).toEqual({
        kind: 'file-refused',
        refusal: { code: 'FILE_INVALID', line: 2 },
      });
    }
  });

  it('reports malformed records by physical line without carrying quote state', () => {
    const result = parseRows(
      record(),
      '',
      HEADER,
      record({ firstName: 'bad"quote' }),
      record({ firstName: '"closed"tail' }),
      record({ firstName: '"closed" ' }),
      record({ firstName: '"broken\nvalue"' }),
      record({ email: 'short@example.test' }).split(',').slice(0, 8).join(','),
      `extra,${record()}`,
      record({ firstName: 'bare\rreturn', email: 'bare-cr@example.test' }),
      record({ email: 'last@example.test' })
    );
    expect(result).toEqual({
      kind: 'rows-refused',
      refusals: Array.from({ length: 10 }, (_, index) => ({
        line: index + 3,
        codes: ['ROW_SHAPE_INVALID'],
      })),
    });
    expect(parseRows(record(), '', '')).toEqual({
      kind: 'rows-refused',
      refusals: [{ line: 3, codes: ['ROW_SHAPE_INVALID'] }],
    });
  });

  it.each([
    ['2026-06-15', []],
    ['2026-06-14', ['PAID_UNTIL_PAST']],
  ])(
    'retains duplicate and field diagnostics before a surplus trailing comma (%s)',
    (paidUntil, codes) => {
      const individual = record({ email: ' Fixture+Dup@EXAMPLE.TEST ' });
      const collective = record({
        email: 'fixture+dup@example.test',
        memberType: 'collective',
        companyCode: '001',
        companyName: 'Synthetic Company',
        paidUntil,
      });
      expect(parseRows(individual, `${collective},`)).toEqual({
        kind: 'rows-refused',
        refusals: [
          { line: 2, codes: ['EMAIL_DUPLICATE_IN_SHEET'] },
          { line: 3, codes: ['ROW_SHAPE_INVALID', ...codes, 'EMAIL_DUPLICATE_IN_SHEET'] },
        ],
      });
    }
  );

  it.each([
    ['populated surplus cell', ',mk,unused', []],
    ['missing final language', '', []],
    ['unsupported language and surplus delimiter', ',en,', ['LANGUAGE_UNSUPPORTED']],
  ])('reports a duplicate despite %s', (_case, suffix, codes) => {
    const prefix = record({ email: ' Fixture@EXAMPLE.TEST ' }).slice(0, -3);
    expect(parseRows(record(), prefix + suffix)).toEqual({
      kind: 'rows-refused',
      refusals: [
        { line: 2, codes: ['EMAIL_DUPLICATE_IN_SHEET'] },
        { line: 3, codes: ['ROW_SHAPE_INVALID', ...codes, 'EMAIL_DUPLICATE_IN_SHEET'] },
      ],
    });
  });

  it('keeps the anchored mailbox when only later columns are shifted', () => {
    const cells = record().split(',');
    cells.splice(4, 0, 'unused');
    expect(parseRows(record(), cells.join(','))).toEqual({
      kind: 'rows-refused',
      refusals: [
        { line: 2, codes: ['EMAIL_DUPLICATE_IN_SHEET'] },
        { line: 3, codes: ['ROW_SHAPE_INVALID', 'EMAIL_DUPLICATE_IN_SHEET'] },
      ],
    });
  });

  it('withholds mailbox diagnostics when the row ends before the mailbox or is shifted or malformed', () => {
    const shifted = record({ lastName: 'fixture@example.test', email: 'other@example.test' });
    const short = record().split(',').slice(0, 2).join(',');
    const malformed = `${record()},bad"quote`;
    expect(parseRows(record(), short, `extra,${shifted}`, malformed)).toEqual({
      kind: 'rows-refused',
      refusals: [
        { line: 3, codes: ['ROW_SHAPE_INVALID'] },
        { line: 4, codes: ['ROW_SHAPE_INVALID'] },
        { line: 5, codes: ['ROW_SHAPE_INVALID'] },
      ],
    });
  });

  it.each([[0x80], [0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf0, 0x9f]])(
    'reports bad UTF-8 on the physical line containing it (%j)',
    (...invalid) => {
      const prefix = encode(`${HEADER}\r\n${record()}\r\n`);
      expect(parsePriorPaidImportCsv(Uint8Array.from([...prefix, ...invalid]), AS_OF)).toEqual({
        kind: 'file-refused',
        refusal: { code: 'FILE_INVALID', line: 3 },
      });
    }
  );
});

describe('prior-paid CSV bounds', () => {
  const uniqueRecord = (index: number, padding = '') =>
    record({ email: `fixture+${index}@example.test`, firstName: `${padding}Synthetic` });

  it.each([1400, 2000])(
    'accepts all %i distinct rows and keeps their physical positions',
    count => {
      const rows = Array.from({ length: count }, (_, index) => uniqueRecord(index));
      const result = parseRows(...rows);
      expect(result.kind).toBe('parsed');
      if (result.kind !== 'parsed') throw new Error('Expected a parsed synthetic sheet');
      expect(result.rows.map(row => row.line)).toEqual(rows.map((_, index) => index + 2));
    }
  );

  it('reports the first physical data line beyond the row cap', () => {
    const rows = Array.from({ length: 2001 }, (_, index) => uniqueRecord(index));
    expect(parseRows(...rows)).toEqual({
      kind: 'file-refused',
      refusal: { code: 'FILE_LIMIT', line: 2002 },
    });
  });

  it('counts extra cells toward the separate file-wide cell cap', () => {
    const rows = Array.from({ length: 2000 }, (_, index) => uniqueRecord(index));
    rows[0] += ',extra';
    expect(parseRows(...rows)).toEqual({
      kind: 'file-refused',
      refusal: { code: 'FILE_LIMIT', line: 2001 },
    });
  });

  it('counts the ten recognizable cells of an overlong physical record toward the file cap', () => {
    const rows = Array.from({ length: 1999 }, (_, index) => uniqueRecord(index));
    const overlong = `${uniqueRecord(1999, ' '.repeat(2048))},extra`;
    expect(Buffer.byteLength(overlong)).toBeGreaterThan(2048);
    expect(parseRows(...rows, overlong)).toEqual({
      kind: 'file-refused',
      refusal: { code: 'FILE_LIMIT', line: 2001 },
    });
  });

  it('refuses an overlong physical record by row shape within the file cell cap', () => {
    const overlong = `${uniqueRecord(0, ' '.repeat(2048))},extra`;
    expect(parseRows(overlong)).toEqual({
      kind: 'rows-refused',
      refusals: [{ line: 2, codes: ['ROW_SHAPE_INVALID'] }],
    });
  });

  it('counts quoting and multibyte text in the exact 1024-byte cell limit', () => {
    const padding = ' '.repeat(1016);
    const cell = (extra: string) => `"${padding}${extra}😀"""`;
    expect(Buffer.byteLength(cell(''))).toBe(1024);
    expect(parseRows(record({ firstName: cell('') }))).toMatchObject({
      kind: 'parsed',
      rows: [{ firstName: '😀"' }],
    });
    expect(parseRows(record({ firstName: cell(' ') }))).toEqual({
      kind: 'rows-refused',
      refusals: [{ line: 2, codes: ['ROW_SHAPE_INVALID'] }],
    });
  });

  it('accepts a 2048-byte physical record with CRLF and refuses another byte', () => {
    const firstName = `"${' '.repeat(1021)}A"`;
    const base = record({ firstName, lastName: '😀' });
    const lastName = ' '.repeat(2048 - Buffer.byteLength(base)) + '😀';
    const exact = record({ firstName, lastName });
    expect(Buffer.byteLength(exact)).toBe(2048);
    expect(parsePriorPaidImportCsv(encode(`${HEADER}\r\n${exact}\r\n`), AS_OF).kind).toBe('parsed');
    expect(parseRows(record({ firstName, lastName, email: ' fixture@example.test' }))).toEqual({
      kind: 'rows-refused',
      refusals: [{ line: 2, codes: ['ROW_SHAPE_INVALID'] }],
    });
  });

  it('counts all file bytes including BOM and optional terminator at the 1.5 MiB limit', () => {
    const max = 1.5 * 1024 * 1024;
    const count = 1500;
    const header = `\uFEFF${HEADER}\n`;
    const rows = Array.from({ length: count }, (_, index) => uniqueRecord(index));
    const remaining = max - Buffer.byteLength(header + rows.join('\n'));
    const basePad = Math.floor(remaining / count);
    const withPadding = rows.map((row, index) => {
      const pad = basePad + (index < remaining % count ? 1 : 0);
      return ' '.repeat(pad) + row;
    });
    const exact = header + withPadding.join('\n');
    expect(Buffer.byteLength(exact)).toBe(max);
    expect(parsePriorPaidImportCsv(encode(exact), AS_OF).kind).toBe('parsed');
    expect(parsePriorPaidImportCsv(encode(exact + '\n'), AS_OF)).toEqual({
      kind: 'file-refused',
      refusal: { code: 'FILE_LIMIT' },
    });
  });
});
