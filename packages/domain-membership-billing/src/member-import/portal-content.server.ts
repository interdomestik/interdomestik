import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import { membershipImportLists as lists } from '@interdomestik/database/schema';
import { withTenant } from '@interdomestik/database/tenant-security';
import { and, eq, inArray } from 'drizzle-orm';
import { principal } from './access.server';
import type { Scope } from './protocol.server';

/**
 * Recorded content: a list with the digest of any group of the sheet, visible under the actor's
 * current assignments. Any one of them blocks the write. It does not say by whom.
 */
export async function recordedContent(tx: TenantTransaction, s: Scope, digests: readonly string[]) {
  const [found] = await tx
    .select({ key: lists.uploadKey })
    .from(lists)
    .where(
      withTenant(
        s.tenant,
        lists.tenantId,
        and(eq(lists.legalEntityId, s.entity), inArray(lists.digest, [...digests]))
      )
    )
    .limit(1);
  return found ?? null;
}

/** True when content with one of these digests is recorded, else null. */
export function uploadRecorded(s: Scope, digests: readonly string[]) {
  return withPrincipalTenantContext(s.authority, async tx => {
    await principal(tx, s);
    const found = await recordedContent(tx, s, digests);
    await principal(tx, s);
    return found ? true : null;
  });
}
