import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  assertSyntheticMessageDatabaseUrl,
  fixture,
  ids,
  homeTenantId,
  otherTenantId,
  session,
  registerMessageRlsFixture,
} from './tenant-context.test-support';
import { asActor } from './message-rls-actors.test-support';
import { registerRecipientBatchCases } from './message-recipient.test-support';
import { registerSupportHandoffOperationCases } from './support-handoff-operation.test-support';
import { registerSupportHandoffReceiptCases } from './support-handoff-receipt.test-support';
import { E2E_USERS } from '../../../../database/src/e2e-users';
const memberAuthority = () =>
  mintTestTenantAuthority(homeTenantId, { userId: ids.member, role: 'member' });
const suite = process.env.MESSAGE_RLS_INTEGRATION === '1' ? describe : describe.skip;

function requireReturnedMessageId(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Expected a persisted message ID');
  }
  return `${value}`;
}

describe('message fixture database safety', () => {
  it('accepts the synthetic CI and task ports without a machine-specific port constraint', () => {
    expect(() =>
      assertSyntheticMessageDatabaseUrl('postgresql://test:test@127.0.0.1:5432/interdomestik_test')
    ).not.toThrow();
    expect(() =>
      assertSyntheticMessageDatabaseUrl('postgresql://test:test@localhost:55435/interdomestik_test')
    ).not.toThrow();
    expect(() =>
      assertSyntheticMessageDatabaseUrl('postgresql://postgres:postgres@127.0.0.1:54322/postgres')
    ).not.toThrow();
  });
  it('rejects remote and non-synthetic databases before creating clients or fixtures', () => {
    expect(() =>
      assertSyntheticMessageDatabaseUrl(
        'postgresql://test:test@db.example.test:5432/interdomestik_test'
      )
    ).toThrow();
    expect(() =>
      assertSyntheticMessageDatabaseUrl('postgresql://test:test@127.0.0.1:5432/production')
    ).toThrow();
    expect(() =>
      assertSyntheticMessageDatabaseUrl('postgresql://test:test@127.0.0.1:5432/postgres')
    ).toThrow();
    expect(() =>
      assertSyntheticMessageDatabaseUrl('postgresql://test:test@db.example.test:54322/postgres')
    ).toThrow();
  });
  it('rejects connection-string options that could redirect the approved target', () => {
    expect(() =>
      assertSyntheticMessageDatabaseUrl(
        'postgresql://test:test@127.0.0.1:5432/interdomestik_test?host=db.example.test'
      )
    ).toThrow();
    expect(() =>
      assertSyntheticMessageDatabaseUrl(
        'postgresql://test:test@127.0.0.1:5432/interdomestik_test?options=unsafe'
      )
    ).toThrow();
  });
});

suite('message operations on a real NOBYPASSRLS connection', () => {
  registerMessageRlsFixture();
  registerRecipientBatchCases();
  registerSupportHandoffReceiptCases();
  registerSupportHandoffOperationCases();
  it('loads the owned public thread and sender projection across repeated reads', async () => {
    const [unscoped] = await fixture.database.dbRls.execute(
      fixture.database.sql`select count(*)::int as count from claim where id=${ids.claim}`
    );
    expect(unscoped.count).toBe(0);
    for (let read = 0; read < 2; read++) {
      const result = await fixture.get({
        ...asActor(ids.member, 'member'),
        claimId: ids.claim,
      });
      expect(result.success).toBe(true);
      expect(result.messages?.map(message => message.id)).toEqual([ids.public]);
      expect(result.messages?.[0].sender).toMatchObject({
        id: ids.staff,
        name: E2E_USERS.KS_STAFF.name,
        role: 'staff',
      });
    }
    const [context] = await fixture.database.dbRls.execute(
      fixture.database.sql`select current_setting('app.current_tenant_id',true) as tenant`
    );
    expect(context.tenant || null).toBeNull();
  });
  it('preserves member/tenant denial, staff assignment and linked-agent denial', async () => {
    expect(
      await fixture.get({ ...asActor(ids.otherMember, 'member'), claimId: ids.claim })
    ).toMatchObject({ success: false });
    expect(
      await fixture.get({
        ...asActor(ids.member, 'member', otherTenantId),
        claimId: ids.claim,
      })
    ).toMatchObject({ success: false });
    expect(
      await fixture.get({ ...asActor(ids.otherMember, 'staff'), claimId: ids.claim })
    ).toMatchObject({ success: false });
    const staff = await fixture.get({ ...asActor(ids.staff, 'staff'), claimId: ids.claim });
    expect(staff.messages?.map(message => message.id)).toEqual(
      expect.arrayContaining([ids.public, ids.internal])
    );
    const agent = await fixture.get({ ...asActor(ids.agent, 'agent'), claimId: ids.claim });
    expect(agent).toEqual({ success: false, error: 'Access denied' });
  });
  it('persists visible recipient receipts while rejecting internal/own/out-of-scope mutations', async () => {
    await fixture.markRead({
      ...asActor(ids.otherMember, 'member'),
      messageIds: [ids.public],
    });
    expect(
      (
        await fixture.database.dbAdmin.query.claimMessages.findFirst({
          where: eq(fixture.database.claimMessages.id, ids.public),
        })
      )?.readAt
    ).toBeNull();
    expect(
      await fixture.markRead({
        ...asActor(ids.member, 'member'),
        messageIds: [ids.public, ids.internal],
      })
    ).toEqual({ success: true });
    expect(
      (
        await fixture.database.dbAdmin.query.claimMessages.findFirst({
          where: eq(fixture.database.claimMessages.id, ids.public),
        })
      )?.readAt
    ).toBeInstanceOf(Date);
    expect(
      (
        await fixture.database.dbAdmin.query.claimMessages.findFirst({
          where: eq(fixture.database.claimMessages.id, ids.internal),
        })
      )?.readAt
    ).toBeNull();
  });
  it('sends a persisted public message with the same transaction and denies member internal send', async () => {
    const result = await fixture.send({
      session: session(ids.member, 'member'),
      authority: memberAuthority(),
      requestHeaders: new Headers(),
      claimId: ids.claim,
      content: 'Synthetic member reply',
    });
    expect(result.success).toBe(true);
    if (!result.success) throw new Error(result.error);
    expect(result.message).toMatchObject({
      content: 'Synthetic member reply',
      senderId: ids.member,
      isInternal: false,
    });
    const reread = await fixture.get({ ...asActor(ids.staff, 'staff'), claimId: ids.claim });
    expect(reread.messages?.map(message => message.id)).toContain(result.message.id);
    await fixture.markRead({
      ...asActor(ids.member, 'member'),
      messageIds: [requireReturnedMessageId(result.message.id)],
    });
    expect(
      (
        await fixture.database.dbAdmin.query.claimMessages.findFirst({
          where: eq(fixture.database.claimMessages.id, result.message.id),
        })
      )?.readAt
    ).toBeNull();
    expect(
      await fixture.send({
        session: session(ids.member, 'member'),
        authority: memberAuthority(),
        requestHeaders: new Headers(),
        claimId: ids.claim,
        content: 'Forbidden private note',
        isInternal: true,
      })
    ).toMatchObject({ success: false });
  });
  it('rolls back the insert when the created-message projection is unavailable', async () => {
    const normalize = await import('@interdomestik/domain-communications/messages/normalize');
    const projection = vi.spyOn(normalize, 'normalizeSelectedMessages').mockReturnValueOnce([]);
    try {
      expect(
        await fixture.send({
          session: session(ids.member, 'member'),
          authority: memberAuthority(),
          requestHeaders: new Headers(),
          claimId: ids.claim,
          content: 'Projection failure rollback',
        })
      ).toMatchObject({ success: false });
      expect(projection).toHaveBeenCalledOnce();
      const persisted = await fixture.database.dbAdmin.query.claimMessages.findMany({
        where: eq(fixture.database.claimMessages.claimId, ids.claim),
      });
      expect(persisted.some(message => message.content === 'Projection failure rollback')).toBe(
        false
      );
    } finally {
      projection.mockRestore();
    }
  });
  it('returns the committed message after a post-commit audit failure without holding the transaction', async () => {
    // Recorded here and asserted after send: the send swallows audit errors, so an expectation
    // inside the callback could not fail the test.
    let visibleToAudit: boolean | undefined;
    const result = await fixture.send({
      session: session(ids.member, 'member'),
      authority: memberAuthority(),
      requestHeaders: new Headers(),
      claimId: ids.claim,
      content: 'Committed before audit failure',
      deps: {
        logAuditEvent: async () => {
          const rows = await fixture.database.withTenantContext(
            { tenantId: homeTenantId, role: 'member' },
            tx =>
              tx.query.claimMessages.findMany({
                where: eq(fixture.database.claimMessages.claimId, ids.claim),
              })
          );
          visibleToAudit = rows.some(
            message => message.content === 'Committed before audit failure'
          );
          throw new Error('Synthetic audit failure');
        },
      },
    });
    expect(result).toMatchObject({ success: true });
    expect(visibleToAudit).toBe(true);
    const persisted = await fixture.database.dbAdmin.query.claimMessages.findMany({
      where: eq(fixture.database.claimMessages.claimId, ids.claim),
    });
    expect(
      persisted.filter(message => message.content === 'Committed before audit failure')
    ).toHaveLength(1);
    if (!result.success) throw new Error('Committed message reported as failed');
    expect(result.message.id).toBe(
      persisted.find(message => message.content === 'Committed before audit failure')?.id
    );
  });
});
