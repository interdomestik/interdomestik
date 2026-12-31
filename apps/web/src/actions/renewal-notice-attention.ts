'use server';

import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';
import { actionFailure, defineAction } from '@/lib/safe-action';
import {
  listNamedRenewalNotices,
  type NamedRenewalNotice,
} from '@interdomestik/domain-membership-billing/renewal-notices';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

const PAGE_SIZE = 50;

function profileHref(memberUserId: string | null) {
  if (memberUserId === null) return null;
  const segment = toLinkPathSegment(memberUserId, STATIC_CHILD_SEGMENTS.adminUsers);
  return segment === null ? undefined : `/admin/users/${segment}`;
}

function displayNotice({
  kind,
  person,
  company,
  memberUserId,
  periodEnd,
  attempts,
}: NamedRenewalNotice) {
  return {
    kind: kind === 'needs_reconciliation' ? ('held' as const) : ('failed' as const),
    name: person,
    company,
    periodEnd,
    attempts,
    profileHref: profileHref(person ? memberUserId : null),
  };
}

const list = defineAction({
  name: 'notifications.listRenewalNoticeAttention',
  basis: { kind: 'role', roles: [ROLES.tenant_admin] },
  input: z.strictObject({}),
  subject: { type: 'none' },
  readOnlySession: true,
  async handler(_input, { authority, session, tenantId }) {
    if (session.user.tenantId !== tenantId)
      return actionFailure('FORBIDDEN', undefined, { reason: 'cross_tenant' });
    const rows = await listNamedRenewalNotices(authority, PAGE_SIZE + 1);
    return { rows: rows.slice(0, PAGE_SIZE).map(displayNotice), hasMore: rows.length > PAGE_SIZE };
  },
});

export async function readRenewalNoticeAttention(input: unknown = {}) {
  const result = await list(input);
  if (result.success && result.data) return result.data;
  if (!result.success && (result.code === 'FORBIDDEN' || result.code === 'UNAUTHORIZED'))
    return 'denied' as const;
  return 'error' as const;
}
