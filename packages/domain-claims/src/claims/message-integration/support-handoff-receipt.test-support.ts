import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { getMemberSupportHandoffReceipt } from '../../support-handoffs/receipt';
import { fixture, homeTenantId, ids, otherTenantId } from './tenant-context.test-support';

const id = (name: string) => `${ids.claim}_handoff_${name}`;
const handoffs = {
  earlier: id('earlier'),
  latest: id('latest'),
  closed: id('closed'),
  otherMember: id('other_member'),
  otherTenant: id('other_tenant'),
};

/** Registered inside the required tenant-context suite, sharing its restricted LOGIN and people. */
export function registerSupportHandoffReceiptCases(): void {
  describe('receipt of a message to the office', () => {
    let read: typeof getMemberSupportHandoffReceipt;
    const as = (userId: string, role = 'member', tenantId = homeTenantId) =>
      mintTestTenantAuthority(tenantId, { userId, role, purpose: 'session' });

    beforeAll(async () => {
      const { dbAdmin, supportHandoffs } = fixture.database;
      await dbAdmin.execute(
        sql.raw(`grant select on table support_handoffs to "${fixture.roleName}"`)
      );
      const row = {
        tenantId: homeTenantId,
        memberId: ids.member,
        subject: 'Question',
        message: 'A question about the offer',
        urgency: 'normal',
        trustRisk: 'low',
        status: 'open',
      };
      await dbAdmin.insert(supportHandoffs).values([
        { ...row, id: handoffs.earlier, createdAt: new Date('2026-12-20T10:00:00.000Z') },
        {
          ...row,
          id: handoffs.latest,
          status: 'accepted',
          createdAt: new Date('2026-12-21T10:00:00.000Z'),
          publicResponse: 'Answer',
          publicResponseAt: new Date('2026-12-21T12:00:00.000Z'),
        },
        {
          ...row,
          id: handoffs.closed,
          status: 'closed',
          createdAt: new Date('2026-12-22T10:00:00.000Z'),
        },
        {
          ...row,
          id: handoffs.otherMember,
          memberId: ids.otherMember,
          createdAt: new Date('2026-12-23T10:00:00.000Z'),
        },
        // The same person under another tenant: only the tenant keeps this row away.
        {
          ...row,
          id: handoffs.otherTenant,
          tenantId: otherTenantId,
          createdAt: new Date('2026-12-24T10:00:00.000Z'),
        },
      ]);
      ({ getMemberSupportHandoffReceipt: read } = await import('../../support-handoffs/receipt'));
    });

    afterAll(async () => {
      const { dbAdmin, supportHandoffs } = fixture.database;
      await dbAdmin
        .delete(supportHandoffs)
        .where(inArray(supportHandoffs.id, Object.values(handoffs)));
    });

    it('reads the latest open message and a named one with their stored time', async () => {
      expect(await read(as(ids.member))).toEqual({
        handoffId: handoffs.latest,
        subject: 'Question',
        message: 'A question about the offer',
        createdAt: '2026-12-21T10:00:00.000Z',
        answered: true,
      });
      expect(await read(as(ids.member, 'user'), handoffs.earlier)).toMatchObject({
        handoffId: handoffs.earlier,
        answered: false,
      });
    });

    it.each(['closed', 'otherMember', 'otherTenant'] as const)(
      'confirms nothing for the message %s',
      async name => {
        expect(await read(as(ids.member), handoffs[name])).toBeNull();
      }
    );

    it('gives a member of another tenant nothing of this one', async () => {
      expect(await read(as(ids.member, 'member', otherTenantId), handoffs.latest)).toBeNull();
      expect(await read(as(ids.otherMember))).toMatchObject({ handoffId: handoffs.otherMember });
    });

    it('refuses every other role and an authority without a session', async () => {
      expect(await read(as(ids.member, 'staff'))).toBeNull();
      expect(await read(as(ids.member, 'agent'))).toBeNull();
      expect(await read(as(ids.member, 'admin'))).toBeNull();
      expect(
        await read(mintTestTenantAuthority(homeTenantId, { userId: ids.member, role: 'member' }))
      ).toBeNull();
    });
  });
}
