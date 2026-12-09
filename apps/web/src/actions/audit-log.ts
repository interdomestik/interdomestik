'use server';

import {
  AUDIT_LOG_PAGE_SIZE,
  listTenantAuditLog,
} from '@/features/admin/audit-log/server/list-audit-log';
import { defineAction } from '@/lib/safe-action';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

/** Read-only audit viewer: the office lead (admin, tenant_admin) of one tenant, no content fields. */
export const listAuditLog = defineAction({
  name: 'auditLog.list',
  basis: { kind: 'role', roles: [ROLES.admin, ROLES.tenant_admin] },
  input: z.strictObject({
    limit: z.number().int().min(1).max(AUDIT_LOG_PAGE_SIZE),
    cursor: z
      .strictObject({
        createdAt: z.iso.datetime({ offset: true }),
        id: z.string().min(1).max(128),
      })
      .optional(),
    action: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9_.:-]+$/)
      .optional(),
    from: day.optional(),
    to: day.optional(),
  }),
  subject: { type: 'none' },
  async handler(input, { authority }) {
    return withTenantAuthority(authority, tx => listTenantAuditLog(tx, input));
  },
});
