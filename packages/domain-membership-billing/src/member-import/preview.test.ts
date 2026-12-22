import { describe, expect, it } from 'vitest';

import { previewMemberImportFile } from './preview';
import { memberImportTemplate } from './template';

const encode = (text: string) => new TextEncoder().encode(text);
// 2028-02-29 11:00 UTC is 12:00 on the same civil day in Skopje.
const asOf = Date.UTC(2028, 1, 29, 11);

describe('member import v1 file preview', () => {
  it('accepts a valid sheet using the Skopje civil day as opening date', () => {
    const bytes = encode(
      `${memberImportTemplate.csv}One,Two,one@example.invalid,,sq,direct,,2028-02-01,2028-02-29,REF-01`
    );
    expect(previewMemberImportFile(bytes, asOf)).toEqual({ ok: true, version: 1, rowCount: 1 });
  });

  it('derives the opening day in Skopje, not UTC', () => {
    // 23:30 UTC on 29 February is 00:30 on 1 March in Skopje, so a sheet paid through the 29th has expired.
    const late = Date.UTC(2028, 1, 29, 23, 30);
    const bytes = encode(
      `${memberImportTemplate.csv}One,Two,one@example.invalid,,sq,direct,,2028-02-01,2028-02-29,REF-01`
    );
    expect(previewMemberImportFile(bytes, late)).toEqual({
      ok: false,
      lines: [{ line: 2, issues: [{ code: 'expired' }] }],
    });
  });

  it('reports a malformed header without echoing content', () => {
    expect(previewMemberImportFile(encode('secret,header\r\nx,y'), asOf)).toEqual({
      ok: false,
      lines: [{ line: 1, issues: [{ code: 'header' }] }],
    });
  });
});

describe('member import preview module surface', () => {
  it('exposes only the format check at runtime', async () => {
    expect(Object.keys(await import('./preview'))).toEqual(['previewMemberImportFile']);
  });
});
