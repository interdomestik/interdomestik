import { Buffer } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { memberImportTemplate, proveSyntheticCompanyImportTemplate } from './template';

const header =
  'first_name,last_name,email,phone,preferred_language,source,company_agreement_reference,start_date,paid_through_date,payment_reference\n';
const agreement = 'WP09A-SKP-2026-01';
const first = `Prove,Nje,wp09a-01@example.invalid,,sq,company,${agreement},2026-11-01,2026-12-19,SYN-A01\n`;
const second = `Prove,Dy,wp09a-02@example.invalid,,mk,company,${agreement},2026-11-02,2026-12-31,SYN-A02\n`;
const csv = header + first + second;
const invalidEmail = first.replace('wp09a-01@example.invalid', 'invalid-email');

const valid = { status: 'valid', version: 1, rowCount: 2, crossSourceComparison: 'unchecked' };
const rejected = { status: 'rejected' };

afterEach(() => vi.restoreAllMocks());

describe('the private synthetic company proof', () => {
  it.each([
    ['LF', csv],
    ['CRLF, independently registered', csv.replaceAll('\n', '\r\n')],
    [
      'normalized quoted source cells',
      header + first + second.replace(`company,${agreement}`, `" company "," ${agreement} "`),
    ],
  ])('summarizes the approved agreement with %s and includes the opening day', (_, content) => {
    expect(proveSyntheticCompanyImportTemplate(Buffer.from(content))).toEqual(valid);
  });

  it('uses a private snapshot even when the caller mutates a Buffer view during decoding', () => {
    const padded = Buffer.from(`padding${csv}padding`);
    const view = padded.subarray('padding'.length, padded.length - 'padding'.length);
    const decode = TextDecoder.prototype.decode;
    vi.spyOn(TextDecoder.prototype, 'decode').mockImplementationOnce(function (
      this: TextDecoder,
      input,
      options
    ) {
      view.fill(0);
      return decode.call(this, input, options);
    });

    expect(proveSyntheticCompanyImportTemplate(view)).toEqual(valid);
    expect(view.every(byte => byte === 0)).toBe(true);
  });

  it.each([
    ['email', header + invalidEmail + second, { line: 2, code: 'field', field: 'email' }],
    ['expired cover', csv.replace('2026-12-19', '2026-12-18'), { line: 2, code: 'expired' }],
    [
      'same-file duplicate',
      csv.replace('wp09a-02@example.invalid', 'WP09A-01@example.invalid'),
      { line: 3, code: 'duplicate' },
    ],
  ])(
    'returns only the physical correction for %s after establishing full scope',
    (_, content, issue) => {
      expect(proveSyntheticCompanyImportTemplate(Buffer.from(content))).toEqual({
        status: 'corrections',
        issues: [issue],
      });
    }
  );

  it.each([
    [
      'wrong agreement and an invalid second email',
      second
        .replace(agreement, 'WP09A-SKP-2026-02')
        .replace('wp09a-02@example.invalid', 'invalid-email'),
    ],
    ['agreement reference case', second.replace(agreement, agreement.toLowerCase())],
    ['source label case', second.replace('company,', 'Company,')],
    ['broker', second.replace(`company,${agreement}`, 'broker,')],
    ['direct', second.replace(`company,${agreement}`, 'direct,')],
    ['missing source', second.replace('company,', ',')],
    ['missing agreement', second.replace(agreement, '')],
    [
      'invalid UTF-8',
      Buffer.concat([
        Buffer.from('Prove,'),
        Buffer.from([0xff]),
        Buffer.from(second.slice('Prove,Dy'.length)),
      ]),
    ],
    ['wrong number of cells', second.replace(`,${agreement}`, '')],
    ['unclosed quote', second.replace('Prove,Dy', '"Prove,Dy')],
    ['record byte limit', second.replace('Prove,Dy', `${'x'.repeat(2049)},Dy`)],
    ['physical row limit', second.repeat(2000)],
  ])('withholds the earlier correction for a registered file with %s', (_, remainder) => {
    const bytes = Buffer.concat([Buffer.from(header + invalidEmail), Buffer.from(remainder)]);
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');

    expect(proveSyntheticCompanyImportTemplate(bytes)).toEqual(rejected);
    // Registered negative fixtures must reach the parser or a stale digest could hide a regression.
    expect(decode.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects unregistered bytes with the same labels before decoding', () => {
    const bytes = Buffer.from(csv.replace('SYN-A02', 'SYN-B02'));
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');

    expect(proveSyntheticCompanyImportTemplate(bytes)).toEqual(rejected);
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects raw bytes over the size limit before decoding', () => {
    const bytes = new Uint8Array(memberImportTemplate.maxBytes + 1);
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');

    expect(proveSyntheticCompanyImportTemplate(bytes)).toEqual(rejected);
    expect(decode).not.toHaveBeenCalled();
  });
});
