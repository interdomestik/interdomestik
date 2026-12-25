'use server';

import { defineFormAction } from '@/lib/safe-action';
import {
  previewMemberImportFile,
  type PreviewDiagnostics,
} from '@interdomestik/domain-membership-billing/member-import/preview';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';
import { MEMBER_IMPORT_PREVIEW_MAX_BYTES, MEMBER_IMPORT_TEMPLATE_MAX_BYTES } from './limits';

const previewFormat = defineFormAction({
  name: 'memberImport.previewFormat',
  basis: { kind: 'role', roles: [ROLES.admin, ROLES.tenant_admin] },
  subject: { type: 'none' },
  input: z.strictObject({ file: z.file().max(MEMBER_IMPORT_PREVIEW_MAX_BYTES) }),
  async handler({ file }) {
    // Held in memory for this request only. Nothing is stored, queried or written, and the result
    // carries line numbers and issue codes, never cell values.
    if (file.size > MEMBER_IMPORT_TEMPLATE_MAX_BYTES) {
      // Answered from the size alone: the sheet is not parsed.
      const preview: PreviewDiagnostics = {
        ok: false,
        lines: [{ line: 1, issues: [{ code: 'limit' }] }],
      };
      return { preview };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { preview: previewMemberImportFile(bytes, Date.now()) };
  },
});

/** Read-only format check of a member list. Authorizes no import, activation or payment. */
export async function previewMemberImportFormat(previousState: unknown, formData: FormData) {
  return previewFormat(previousState, formData);
}
