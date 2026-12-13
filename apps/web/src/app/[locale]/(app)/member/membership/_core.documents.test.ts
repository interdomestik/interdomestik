import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';

import { getMembershipCoreMocks } from './membership-core-test-support';
const hoisted = getMembershipCoreMocks();

import { getMemberDocumentsCore } from './_core';

describe('getMemberDocumentsCore document lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.findDocumentsMany.mockResolvedValue([]);
  });

  it('filters out soft-deleted member documents', async () => {
    await getMemberDocumentsCore({
      tenantId: 'tenant-ks',
      userId: 'member-1',
    });

    const queryArg = hoisted.findDocumentsMany.mock.calls[0]?.[0] as
      | {
          where?: (
            docs: { deletedAt: string; entityId: string; entityType: string; tenantId: string },
            operators: {
              and: (...args: unknown[]) => unknown;
              eq: (left: unknown, right: unknown) => unknown;
            }
          ) => unknown;
        }
      | undefined;

    const whereAnd = vi.fn((...args: unknown[]) => ({ op: 'and', args }));
    const whereEq = vi.fn((left: unknown, right: unknown) => ({ op: 'eq', left, right }));

    queryArg?.where?.(
      {
        deletedAt: 'documents.deleted_at',
        entityId: 'documents.entity_id',
        entityType: 'documents.entity_type',
        tenantId: 'documents.tenant_id',
      },
      {
        and: whereAnd,
        eq: whereEq,
      }
    );

    expect(hoisted.isNull).toHaveBeenCalledWith('documents.deleted_at');
    expect(whereAnd).toHaveBeenCalledWith(
      expect.objectContaining({ left: 'documents.entity_type', right: 'member' }),
      expect.objectContaining({ left: 'documents.entity_id', right: 'member-1' }),
      expect.objectContaining({ left: 'documents.tenant_id', right: 'tenant-ks' }),
      expect.objectContaining({ field: 'documents.deleted_at', op: 'isNull' })
    );
  });

  it('refuses personal document metadata for the agent before lookup', async () => {
    const docs = [{ id: 'personal-document' }];
    hoisted.findDocumentsMany.mockResolvedValue(docs);
    hoisted.authorize.mockResolvedValueOnce(
      mintTestTenantAuthority('tenant-ks', {
        userId: 'member-1',
        role: 'agent',
        purpose: 'session',
      })
    );
    const args = { tenantId: 'tenant-ks', userId: 'member-1' };
    await expect(getMemberDocumentsCore(args)).resolves.toEqual([]);
    expect(hoisted.findDocumentsMany).not.toHaveBeenCalled();
    await expect(getMemberDocumentsCore(args)).resolves.toEqual(docs);
    expect(hoisted.findDocumentsMany).toHaveBeenCalledOnce();
  });
});
