import {
  auditLog,
  claimInformationRequestEvidence,
  claims,
  type TenantTransaction,
} from '@interdomestik/database';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const notifyAnswered = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestAnsweredNotification: notifyAnswered,
}));
import { linkInformationRequestEvidence } from './evidence-confirmation';

const pg = new PgDialect();
const scope = {
  tenantId: 'tenant-ks',
  claimId: 'claim-1',
  actorId: 'member-1',
  informationRequestId: 'request-1',
};

function setup(claimRow: { staffId: string | null; title: string } | null) {
  const inserts: unknown[] = [];
  const claimReads: unknown[][] = [];
  const tx = {
    insert: vi.fn((table: unknown) => ({
      values: (row: unknown) => {
        inserts.push(table);
        return Promise.resolve(row);
      },
    })),
    select: vi.fn(() => ({
      from: (table: unknown) => {
        expect(table).toBe(claims);
        return {
          where: (where: SQL) => {
            claimReads.push(pg.sqlToQuery(where).params);
            return { limit: () => Promise.resolve(claimRow ? [claimRow] : []) };
          },
        };
      },
    })),
  };
  return { tx: tx as unknown as TenantTransaction, inserts, claimReads };
}

beforeEach(() => vi.resetAllMocks());

describe('request-linked evidence notice', () => {
  it('notifies the current assignee of the claim in the link transaction', async () => {
    const h = setup({ staffId: 'staff-1', title: 'Car damage' });
    await linkInformationRequestEvidence(h.tx, scope, 'doc-1');
    expect(h.inserts).toEqual([claimInformationRequestEvidence, auditLog]);
    expect(h.claimReads).toEqual([['tenant-ks', 'claim-1']]);
    expect(notifyAnswered).toHaveBeenCalledExactlyOnceWith(h.tx, {
      tenantId: 'tenant-ks',
      claimId: 'claim-1',
      requestId: 'request-1',
      claimTitle: 'Car damage',
      documentId: 'doc-1',
      staffId: 'staff-1',
    });
  });

  it('passes an unassigned claim on so the skipped notice is recorded', async () => {
    const h = setup({ staffId: null, title: 'Car damage' });
    await linkInformationRequestEvidence(h.tx, scope, 'doc-1');
    expect(notifyAnswered).toHaveBeenCalledExactlyOnceWith(
      h.tx,
      expect.objectContaining({ staffId: null })
    );
  });

  it('sends no notice for an upload that answers no request', async () => {
    const h = setup({ staffId: 'staff-1', title: 'Car damage' });
    await linkInformationRequestEvidence(h.tx, { ...scope, informationRequestId: null }, 'doc-1');
    expect(h.inserts).toEqual([]);
    expect(notifyAnswered).not.toHaveBeenCalled();
  });

  it('fails the link when the notice cannot be written', async () => {
    const h = setup({ staffId: 'staff-1', title: 'Car damage' });
    notifyAnswered.mockRejectedValueOnce(new Error('notification insert failed'));
    await expect(linkInformationRequestEvidence(h.tx, scope, 'doc-1')).rejects.toThrow(
      'notification insert failed'
    );
  });
});
