'use server';

import { auditLogSearchFields } from '@/features/admin/audit-log/audit-log-search-fields';
import {
  AUDIT_LOG_PAGE_SIZE,
  listTenantAuditLog,
} from '@/features/admin/audit-log/server/list-audit-log';
import { defineAction } from '@/lib/safe-action';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

/** Read-only audit viewer: the office lead (admin, tenant_admin) of one tenant, no content fields. */
export const listAuditLog = defineAction({
  name: 'auditLog.list',
  basis: { kind: 'role', roles: [ROLES.admin, ROLES.tenant_admin] },
  input: z.strictObject({
    limit: z.number().int().min(1).max(AUDIT_LOG_PAGE_SIZE),
    ...auditLogSearchFields,
  }),
  subject: { type: 'none' },
  async handler(input, { authority }) {
    return withTenantAuthority(authority, tx => listTenantAuditLog(tx, input));
  },
});
