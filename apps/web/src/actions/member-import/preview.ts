'use server';

import { defineFormAction } from '@/lib/safe-action';
import { previewMemberImportFile } from '@interdomestik/domain-membership-billing/member-import/preview';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

/** Hard bound on what is read into memory. The v1 template's own limit (2 MiB) is answered as a file issue. */
export const MEMBER_IMPORT_PREVIEW_MAX_BYTES = 4 * 1024 * 1024;

const previewFormat = defineFormAction({
  name: 'memberImport.previewFormat',
  basis: { kind: 'role', roles: [ROLES.admin, ROLES.tenant_admin] },
  subject: { type: 'none' },
  input: z.strictObject({ file: z.file().max(MEMBER_IMPORT_PREVIEW_MAX_BYTES) }),
  async handler({ file }) {
    // Held in memory for this request only. Nothing is stored, queried or written, and the result
    // carries line numbers and issue codes, never cell values.
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { preview: previewMemberImportFile(bytes, Date.now()) };
  },
});

/** Read-only format check of a member list. Authorizes no import, activation or payment. */
export async function previewMemberImportFormat(formData: FormData) {
  return previewFormat(undefined, formData);
}
