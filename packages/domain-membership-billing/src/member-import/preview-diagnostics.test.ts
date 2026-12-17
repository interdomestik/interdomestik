import { describe, expect, it } from 'vitest';

import { previewMemberImportDiagnostics } from './preview-diagnostics';
import { memberImportTemplate } from './template';

const openingDate = '2028-02-29';
const encode = (text: string) => new TextEncoder().encode(text);

function sheet(...rows: string[]) {
  return encode(memberImportTemplate.csv + rows.join('\r\n'));
}

describe('member import v1 preview diagnostics', () => {
  it('returns only the version and count for a valid sheet', () => {
    const bytes = sheet(
      '"Emë, Test",Mostër,one@example.invalid,,sq,direct,,2028-02-01,2028-02-29,REF-01',
      'Име,Пример,two@example.invalid,,mk,company,AGR-02,2028-02-02,2028-03-01,REF-02'
    );

    expect(previewMemberImportDiagnostics(bytes, openingDate)).toEqual({
      ok: true,
      version: 1,
      rowCount: 2,
    });
  });

  it('returns every issue by physical line for a mixed sheet and omits row values and count', () => {
    const bytes = sheet(
      'Emë,Mostër,ONE@example.invalid,,sq,direct,,2028-02-01,2028-02-29,REF-01',
      'Име,Пример,invalid-email,,en,company,,2028-02-02,2028-03-01,REF-02',
      'Test,Mostër,one@example.invalid,,sq,broker,,2028-02-01,2028-02-28,REF-03',
      'Име,Пример,two@example.invalid,,mk,company,AGR-04,2028-02-02,2028-03-01,REF-04'
    );

    expect(previewMemberImportDiagnostics(bytes, openingDate)).toEqual({
      ok: false,
      lines: [
        {
          line: 3,
          issues: [
            { code: 'field', field: 'email' },
            { code: 'field', field: 'preferred_language' },
            { code: 'field', field: 'company_agreement_reference' },
          ],
        },
        { line: 4, issues: [{ code: 'expired' }, { code: 'duplicate' }] },
      ],
    });
  });

  it('groups a malformed header at line one', () => {
    expect(previewMemberImportDiagnostics(encode('wrong,header'), openingDate)).toEqual({
      ok: false,
      lines: [{ line: 1, issues: [{ code: 'header' }] }],
    });
  });

  it('reports the physical line of invalid UTF-8 after a valid row', () => {
    const firstRow = 'Emë,Mostër,one@example.invalid,,sq,direct,,2028-02-01,2028-02-29,REF-01';
    const bytes = Uint8Array.of(...sheet(firstRow, ''), 0xff);

    expect(previewMemberImportDiagnostics(bytes, openingDate)).toEqual({
      ok: false,
      lines: [{ line: 3, issues: [{ code: 'encoding' }] }],
    });
  });
});
