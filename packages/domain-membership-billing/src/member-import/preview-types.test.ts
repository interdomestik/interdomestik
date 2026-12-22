import { createRequire } from 'node:module';

import type { PreviewDiagnostics } from '@interdomestik/domain-membership-billing/member-import/preview-types';
import { describe, expect, expectTypeOf, it } from 'vitest';

import manifest from '../../package.json';
import type { previewMemberImportDiagnostics } from './preview-diagnostics';

type PublicPreviewModule =
  typeof import('@interdomestik/domain-membership-billing/member-import/preview-types');

describe('member import preview type export', () => {
  it('uses the canonical result type and exports no values', () => {
    expectTypeOf<PreviewDiagnostics>().toEqualTypeOf<
      ReturnType<typeof previewMemberImportDiagnostics>
    >();
    expectTypeOf<keyof PublicPreviewModule>().toBeNever();
  });

  it('admits type resolution only and denies runtime resolution of the subpath', () => {
    const subpath = 'member-import/preview-types';
    expect(manifest.exports[`./${subpath}`]).toEqual({
      types: './src/member-import/preview-types.ts',
    });
    expect(() => createRequire(import.meta.url).resolve(`${manifest.name}/${subpath}`)).toThrow(
      expect.objectContaining({ code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
    );
  });
});
