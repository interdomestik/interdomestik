import { auth } from '@/lib/auth';
import { resolveMemberAcceptanceForRequest } from '@/lib/privacy/require-member-acceptance';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { headers } from 'next/headers';

export type Session = Awaited<ReturnType<typeof auth.api.getSession>>;

/**
 * Session and tenant authority of the request, without the legal-acceptance gate (acknowledging a
 * notice stays available). Both come from one session resolution (authorizeSessionTenant).
 */
export async function getActionContext() {
  const requestHeaders = await headers();
  const authorized = await authorizeSessionTenant(requestHeaders);
  return {
    session: authorized?.session ?? null,
    authority: authorized?.authority ?? null,
    requestHeaders,
  };
}

export async function getAuthorizedActionContext() {
  const requestHeaders = await headers();
  const admission = await resolveMemberAcceptanceForRequest(requestHeaders);
  if (!admission.ok && admission.failure.code === 'acceptance_required') {
    throw new Error(admission.failure.code);
  }
  return {
    session: admission.ok ? admission.authorized.session : null,
    authority: admission.ok ? admission.authorized.authority : null,
    requestHeaders,
  };
}
