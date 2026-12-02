import { auditLog, user } from '@interdomestik/database';
import { and, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { withDisposableClient } from '../../../../packages/database/src/disposable-client';

export async function cleanupBranchFixtureUsers(
  setupUrl: string,
  userIds: readonly string[],
  tenantIds: readonly [string, string]
): Promise<void> {
  await withDisposableClient(
    setupUrl,
    { applicationName: 'e2e-branch-overview-cleanup' },
    async client => {
      await drizzle(client).transaction(async tx => {
        await tx
          .delete(auditLog)
          .where(and(inArray(auditLog.actorId, userIds), inArray(auditLog.tenantId, tenantIds)));
        await tx.delete(user).where(inArray(user.id, userIds));
      });
    }
  );
}
