import 'server-only';

import { projectAgentContactPage } from '@/actions/office-agent-contact.projection';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import {
  listOfficeAgentContactRequests,
  listOpenAgentContactRequests,
} from '@interdomestik/domain-claims/office-agent-contact';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

export async function readOfficeContactPage(authority: TenantAuthority, caseId: string) {
  try {
    const result = await listOfficeAgentContactRequests(authority, { caseId });
    if (result.success) return result.data;
    return result.error === 'not_found' ? undefined : null;
  } catch {
    return null;
  }
}

export async function readAgentContactPage() {
  try {
    const authorized = await authorizeSessionTenant();
    if (authorized?.session.user.role !== 'agent') return undefined;
    const result = await listOpenAgentContactRequests(authorized.authority, {});
    if (result.success) return projectAgentContactPage(result.data);
    return result.error === 'not_found' ? undefined : null;
  } catch {
    return null;
  }
}
