import 'server-only';

import { auth } from '@/lib/auth';
import { releaseClass } from '@/lib/runtime-environment';
import type { ProtectedActionContext } from '@/lib/safe-action';
import { readActiveTenantId } from '@interdomestik/database';
import { assertRlsConnectionRoleReady } from '@interdomestik/database/db';
import { classifySeedTarget } from '@interdomestik/database/seed-target-classification';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  openImportReviewPortal,
  openStaffImportPortal,
  type ImportReviewPortal,
  type PortalContext,
  type StaffImportPortal,
} from '@interdomestik/domain-membership-billing/member-import/portal';

type Context = Pick<ProtectedActionContext, 'authority' | 'requestHeaders'>;

const RESTRICTED_LOGIN = /^interdomestik_(?:runtime_rls|e2e_runtime(?:_[a-z0-9]{1,24})?)$/u;

/**
 * True only for the local E2E class with two explicit disposable URLs of one database, whose tenant
 * connection is a restricted login that proves its posture. Every other runtime has no portal.
 */
export function isSyntheticImportRuntime(
  env: Readonly<NodeJS.Dict<string>> = process.env
): boolean {
  if (releaseClass(env) !== 'local-e2e' || env.REQUIRE_RLS_INTEGRATION !== '1') return false;
  const { admin, rls } = classifySeedTarget(env).expected;
  return (
    admin.host === rls.host &&
    admin.port === rls.port &&
    admin.database === rls.database &&
    RESTRICTED_LOGIN.test(rls.user)
  );
}

/**
 * One fresh session against the admitted authority. The registrar sets both authority tenants from
 * the access scope, so the stored home tenant is compared here.
 */
async function readLiveSession({ authority, requestHeaders }: Context) {
  const { accessTenantId, principal } = readTenantAuthority(authority);
  const fresh = await auth.api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  const bound =
    fresh !== null &&
    principal !== null &&
    fresh.user.id === principal.userId &&
    fresh.session.userId === fresh.user.id &&
    fresh.user.role === principal.role &&
    fresh.user.tenantId === accessTenantId &&
    new Date(fresh.session.expiresAt).getTime() > Date.now();
  if (!bound) return null;
  const active = await readActiveTenantId(accessTenantId);
  return { session: fresh.session.id, tenantId: accessTenantId, active: active === accessTenantId };
}

/** `forbidden` when the session no longer holds; `unavailable` outside the synthetic fixture. */
async function openPortal<Portal>(
  context: Context,
  open: (portal: PortalContext) => Portal | null
): Promise<Portal | 'forbidden' | 'unavailable'> {
  if (!isSyntheticImportRuntime()) return 'unavailable';
  await assertRlsConnectionRoleReady();
  const opened = await readLiveSession(context);
  if (!opened?.active) return 'forbidden';
  const portal = open({
    authority: context.authority,
    session: opened.session,
    live: async authority => {
      const current = await readLiveSession({ ...context, authority });
      return current === null
        ? null
        : {
            tenantId: current.tenantId,
            tenantActive: current.active,
            sessionActive: current.session === opened.session,
          };
    },
  });
  return portal ?? 'unavailable';
}

export const openStaffImports = (
  context: Context
): Promise<StaffImportPortal | 'forbidden' | 'unavailable'> =>
  openPortal(context, openStaffImportPortal);

/** The delegated review portal under the same runtime, session and tenant checks. */
export const openImportReviews = (
  context: Context
): Promise<ImportReviewPortal | 'forbidden' | 'unavailable'> =>
  openPortal(context, openImportReviewPortal);
