import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { ensureTenantId, UnauthorizedError } from '@interdomestik/shared-auth';

// Define a minimal session interface that matches what we expect from auth()
// Adapting to your project's `Session` type which seems to be from 'better-auth' or 'next-auth'
// checking usages... usually inferred.
// We'll trust the caller passes the session object.

export interface ClaimsAccessContext {
  tenantId: string;
  role: string;
  branchId: string | null;
  userId: string;
}

// Minimal session type for what we consume here
export interface ClaimsSession {
  user: {
    id: string;
    role?: string | null;
    branchId?: string | null;
    tenantId?: string | null;
  };
}

/** A session and the tenant authority minted from it by authorizeSessionTenant. */
export type ClaimsListAuthorization = Readonly<{
  session: ClaimsSession;
  authority: TenantAuthority;
}>;

export function ensureClaimsAccess(session: ClaimsSession | null): ClaimsAccessContext {
  if (!session || !session.user) {
    throw new UnauthorizedError();
  }

  const tenantId = ensureTenantId(session);
  const user = session.user;
  const role = user.role || 'member';
  const branchId = user.branchId || null;
  const userId = user.id;

  // We return the context, the Query Builder will apply the strict filters.
  return {
    tenantId,
    role,
    branchId,
    userId,
  };
}
