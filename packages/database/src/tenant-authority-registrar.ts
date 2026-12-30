// The one minting entry outside packages/database. Its callers are a fixed, reviewed list (the
// request-session producer in apps/web and the seed CLI); the db-access guard refuses any other
// import, alias or re-export of it. Producers inside packages/database import the internal module.
export { mintTenantAuthority, type TenantAuthorityGrant } from './tenant-authority';
export { mintAuthDeliveryAuthority, type AuthDeliveryScope } from './auth-delivery-authority';

import { withTenantContext, type TenantTransaction } from './tenant';
import {
  requireAuthDeliveryBinding,
  type AuthDeliveryAuthority,
  type AuthDeliveryScope,
} from './auth-delivery-authority';

// The guard admits only the communications outcome store. The capability is never a session
// or a general tenant authority. Check expiry again before returning a result or committing.
export async function runAuthDeliveryTransaction<T>(
  authority: AuthDeliveryAuthority,
  binding: AuthDeliveryScope,
  work: (tx: TenantTransaction, scope: AuthDeliveryScope) => Promise<T>
): Promise<T> {
  const scope = requireAuthDeliveryBinding(authority, binding);
  return withTenantContext({ tenantId: scope.tenantId }, async tx => {
    requireAuthDeliveryBinding(authority, scope);
    const result = await work(tx, scope);
    requireAuthDeliveryBinding(authority, scope);
    return result;
  });
}
