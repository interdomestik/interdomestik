import { resolvePublicAdmission } from '@/lib/tenant/public-admission-tenant';
import { resolveTenantFromHost, type TenantId } from '@/lib/tenant/tenant-hosts';
import { headers } from 'next/headers';

/**
 * The country whose office answers on the host of this request, by the rule of the public home: the
 * office answers for its country. The shared door belongs to none, so there it is null and the
 * language decides. It names a contact only and grants nothing.
 */
export async function readPublicContactCountry(): Promise<TenantId | null> {
  const requestHeaders = await headers();
  const admission = resolvePublicAdmission(requestHeaders);
  if (admission) return admission.kind === 'country' ? admission.tenantId : null;
  return resolveTenantFromHost(requestHeaders.get('host') ?? '');
}
