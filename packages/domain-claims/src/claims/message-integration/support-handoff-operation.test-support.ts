import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { createMemberSupportHandoffCore } from '../../support-handoffs/create';
import type { getMemberSupportHandoffReceiptOfDraft } from '../../support-handoffs/receipt';
import { fixture, homeTenantId, ids, otherTenantId } from './tenant-context.test-support';

/** One draft is one stored message, on the restricted LOGIN of the tenant-context suite. */
export function registerSupportHandoffOperationCases(): void {
  describe('one message to the office for one draft', () => {
    let create: typeof createMemberSupportHandoffCore;
    let readDraft: typeof getMemberSupportHandoffReceiptOfDraft;
    const drafts: string[] = [];
    const audit = vi.fn();
    const as = (userId: string, tenantId: string) =>
      mintTestTenantAuthority(tenantId, { userId, role: 'member', purpose: 'session' });
    const send = (
      operationId: string,
      change: Record<string, unknown> = {},
      userId = ids.member,
      tenantId = homeTenantId
    ) => {
      drafts.push(operationId);
      return create(
        {
          authority: as(userId, tenantId),
          input: {
            contactPreference: 'staff_reply',
            message: 'Is the sensor missing in the offer?',
            operationId,
            subject: 'Offer',
            ...change,
          },
          session: { user: { id: userId, role: 'member', tenantId, branchId: ids.otherBranch } },
        },
        { logAuditEvent: audit }
      );
    };
    const stored = async (operationId: string) => {
      const { dbAdmin, supportHandoffs } = fixture.database;
      return dbAdmin
        .select()
        .from(supportHandoffs)
        .where(eq(supportHandoffs.id, `support_handoff_${operationId}`));
    };
    const conflict = { success: false, code: 'CONFLICT' };

    beforeAll(async () => {
      await fixture.database.dbAdmin.execute(
        sql.raw(`grant select, insert on table support_handoffs to "${fixture.roleName}"`)
      );
      ({ createMemberSupportHandoffCore: create } = await import('../../support-handoffs/create'));
      ({ getMemberSupportHandoffReceiptOfDraft: readDraft } =
        await import('../../support-handoffs/receipt'));
    });

    afterEach(async () => {
      audit.mockClear();
      const { dbAdmin, supportHandoffs } = fixture.database;
      for (const operationId of drafts.splice(0)) {
        await dbAdmin
          .delete(supportHandoffs)
          .where(eq(supportHandoffs.id, `support_handoff_${operationId}`));
      }
    });

    it('stores one row for one id, sent again or sent twice at once', async () => {
      const operationId = randomUUID();
      const receipt = { success: true, data: { id: `support_handoff_${operationId}` } };
      expect(await Promise.all([send(operationId), send(operationId)])).toEqual([receipt, receipt]);
      expect(await send(operationId)).toEqual(receipt);
      expect(await stored(operationId)).toHaveLength(1);
      expect(audit).toHaveBeenCalledOnce();
    });

    it('answers the repeat also after the office has closed the message', async () => {
      const operationId = randomUUID();
      await send(operationId);
      const { dbAdmin, supportHandoffs } = fixture.database;
      await dbAdmin
        .update(supportHandoffs)
        .set({ status: 'closed' })
        .where(eq(supportHandoffs.id, `support_handoff_${operationId}`));
      expect(await send(operationId)).toMatchObject({ success: true });
      expect(await readDraft(as(ids.member, homeTenantId), operationId)).toMatchObject({
        closed: true,
      });
    });

    it.each([
      ['text', { message: 'A quite different message' }],
      ['case', { claimId: ids.claim }],
    ])('refuses the same id with another %s and keeps the first', async (_name, change) => {
      const operationId = randomUUID();
      await send(operationId);
      expect(await send(operationId, change)).toMatchObject(conflict);
      const [row] = await stored(operationId);
      expect(row).toMatchObject({ claimId: null, message: 'Is the sensor missing in the offer?' });
    });

    it.each([
      ['member', () => ids.otherMember, homeTenantId],
      ['tenant', () => ids.member, otherTenantId],
    ])('refuses the same id for another %s and shows it nothing', async (_name, user, tenantId) => {
      const operationId = randomUUID();
      await send(operationId);
      expect(await send(operationId, {}, user(), tenantId)).toMatchObject(conflict);
      expect(await readDraft(as(user(), tenantId), operationId)).toBeNull();
      expect(await stored(operationId)).toMatchObject([
        { memberId: ids.member, tenantId: homeTenantId },
      ]);
    });

    it('knows one draft from another, whatever was sent last', async () => {
      const [first, second, third] = [randomUUID(), randomUUID(), randomUUID()];
      await send(first);
      await send(second, { message: 'Another message, sent later' });
      const member = as(ids.member, homeTenantId);
      expect(await readDraft(member, first)).toMatchObject({
        handoffId: `support_handoff_${first}`,
      });
      // The same words were stored under another id: this draft still has nothing.
      expect(await readDraft(member, third)).toBeNull();
    });
  });
}
