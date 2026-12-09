import { claims, type TenantTransaction } from '@interdomestik/database';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import { buildAccessibleClaimIdsSubquery, isMessageParticipant } from './access';

describe('agent message admission', () => {
  it('does not admit agents as message participants', () => {
    expect(isMessageParticipant('agent')).toBe(false);
  });

  it.each([null, 'branch-a', 'branch-b'])(
    'builds an empty tenant-scoped claim filter for agent branch %s',
    branchId => {
      const where = vi.fn();
      const from = vi.fn(() => ({ where }));
      const tx = { select: vi.fn(() => ({ from })) } as unknown as TenantTransaction;
      buildAccessibleClaimIdsSubquery({
        branchId,
        role: 'agent',
        tenantId: 'tenant-1',
        userId: 'agent-1',
        tx,
      });

      expect(from).toHaveBeenCalledExactlyOnceWith(claims);
      const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
      expect(query.sql).toBe('("claim"."tenant_id" = $1 and "claim"."id" <> "claim"."id")');
      expect(query.params).toEqual(['tenant-1']);
    }
  );
});
