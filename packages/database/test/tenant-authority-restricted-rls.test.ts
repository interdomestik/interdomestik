import assert from 'node:assert/strict';
import test from 'node:test';

import { eq, inArray, sql } from 'drizzle-orm';

import { claimMessages, claims } from '../src/schema';
import type { TenantTransaction } from '../src/tenant';
import type { TenantAuthority } from '../src/tenant-authority';
import { TEST_DB_ROLE } from './rls-test-connection';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

const POOL_SIZE = 1;
const TEST_LIFETIME_MS = 60 * 60_000;

class DeliberateAbort extends Error {}

type Gucs = { pid: number; tenant: string | null; access: string | null; role: string | null };

const GUC_PROBE = sql`
  select pg_backend_pid() as pid,
    nullif(current_setting('app.current_tenant_id', true), '') as tenant,
    nullif(current_setting('app.current_access_tenant_id', true), '') as access,
    nullif(current_setting('app.user_role', true), '') as role`;

const byText = (a: string, b: string): number => a.localeCompare(b);
const withoutPid = (row: Gucs | undefined): Omit<Gucs, 'pid'> | undefined =>
  row && { tenant: row.tenant, access: row.access, role: row.role };

// Plan070 §4: the isolation U2-b proves for withTenantContext, proved through the entry the
// application calls. Transactions below are opened by withTenantAuthority with registered tokens
// on the restricted LOGIN role, so the descriptor alone decides tenant, access tenant and role.
test('withTenantAuthority confines the restricted role under concurrency, expiry and rollback', async t => {
  const session = await openS8RestrictedSession(t, { DB_MAX_CONNECTIONS: String(POOL_SIZE) });
  if (!session) return;
  const { adminDb, fixture, dbRls } = session;
  const { ks, mk } = fixture;
  const messageTenants = async (tx: TenantTransaction) =>
    (
      await tx
        .select({ tenantId: claimMessages.tenantId })
        .from(claimMessages)
        .where(inArray(claimMessages.id, [ks.messageId, mk.messageId]))
    ).map(row => row.tenantId);
  const gucsOf = async (tx: Pick<TenantTransaction, 'execute'>) =>
    (await tx.execute<Gucs>(GUC_PROBE))[0];
  const adminMessage = async (id: string) =>
    (await adminDb.select().from(claimMessages).where(eq(claimMessages.id, id)))[0];
  try {
    const [{ withTenantAuthority }, { mintTestTenantAuthority }, { mintTenantAuthority }] =
      await Promise.all([
        import('../src/tenant-authority-context'),
        import('../src/testing/tenant-authority'),
        import('../src/tenant-authority'),
      ]);
    const authorityFor = (tenantId: string, role: string | null): TenantAuthority =>
      role === null
        ? mintTestTenantAuthority(tenantId)
        : mintTestTenantAuthority(tenantId, { userId: ks.userId, role });

    await t.test('runs as the restricted role with row security not bypassable', async () => {
      const [row] = await withTenantAuthority(authorityFor(KS_TENANT_ID, 'staff'), tx =>
        tx.execute<{ currentUser: string; bypass: boolean }>(sql`
          select current_user as "currentUser", rolbypassrls as bypass
          from pg_roles where rolname = current_user`)
      );
      assert.deepEqual(row, { currentUser: TEST_DB_ROLE, bypass: false });
    });

    await t.test('owner and access tenants diverge exactly as the descriptor says', async () => {
      const delegated = mintTenantAuthority({
        tenantId: KS_TENANT_ID,
        accessTenantId: MK_TENANT_ID,
        purpose: 'test',
        principal: { userId: mk.userId, role: 'staff', branchId: null, agentId: null },
      });
      const claimIds = [ks.claimId, mk.claimId, fixture.delegatedClaimId];
      const view = await withTenantAuthority(delegated, async tx => {
        const gucs = withoutPid(await gucsOf(tx));
        const visible = await tx
          .select({ id: claims.id })
          .from(claims)
          .where(inArray(claims.id, claimIds));
        return {
          gucs,
          messages: await messageTenants(tx),
          claims: visible.map(row => row.id).sort(byText),
          updated: await tx
            .update(claims)
            .set({ title: 'tampered' })
            .where(inArray(claims.id, [ks.claimId, fixture.delegatedClaimId]))
            .returning({ id: claims.id }),
        };
      });
      assert.deepEqual(view, {
        gucs: { tenant: KS_TENANT_ID, access: MK_TENANT_ID, role: 'staff' },
        messages: [MK_TENANT_ID],
        claims: [mk.claimId, fixture.delegatedClaimId].sort(byText),
        updated: [],
      });
    });

    await t.test('one backend resets across tenants, roles, commits and rollback', async () => {
      const login = sql<{
        login: string;
        active: string;
      }>`select session_user as login, current_user as active`;
      const pid = (await gucsOf(dbRls)).pid;
      for (const [tenant, role, abort] of [
        [KS_TENANT_ID, 'staff', false],
        [MK_TENANT_ID, 'agent', true],
        [KS_TENANT_ID, 'admin', false],
        [MK_TENANT_ID, 'staff', false],
      ] as const) {
        const own = tenant === KS_TENANT_ID ? ks : mk;
        const foreign = own === ks ? mk : ks;
        const task = withTenantAuthority(
          mintTestTenantAuthority(tenant, { userId: own.userId, role }),
          async tx => {
            assert.deepEqual(await gucsOf(tx), { pid, tenant, access: tenant, role });
            assert.deepEqual((await tx.execute(login))[0], {
              login: TEST_DB_ROLE,
              active: TEST_DB_ROLE,
            });
            assert.deepEqual(await messageTenants(tx), [tenant]);
            assert.deepEqual(
              await tx
                .update(claimMessages)
                .set({ content: 'denied' })
                .where(eq(claimMessages.id, foreign.messageId))
                .returning(),
              []
            );
            if (abort) {
              assert.equal(
                (
                  await tx
                    .update(claimMessages)
                    .set({ content: 'rolled back' })
                    .where(eq(claimMessages.id, own.messageId))
                    .returning()
                ).length,
                1
              );
              throw new DeliberateAbort();
            }
          }
        );
        if (abort) await assert.rejects(task, DeliberateAbort);
        else await task;
        assert.deepEqual(await gucsOf(dbRls), { pid, tenant: null, access: null, role: null });
        assert.deepEqual((await dbRls.execute(login))[0], {
          login: TEST_DB_ROLE,
          active: TEST_DB_ROLE,
        });
        assert.equal((await adminMessage(own.messageId))?.content, 'original ' + tenant);
      }
    });

    await t.test('an expired authority never opens a transaction', async () => {
      const original = dbRls.transaction;
      let entered = 0;
      dbRls.transaction = ((...args: Parameters<typeof original>) => {
        entered += 1;
        return original.apply(dbRls, args);
      }) as typeof original;
      try {
        await withTenantAuthority(authorityFor(KS_TENANT_ID, 'staff'), async () => undefined);
        assert.equal(entered, 1, 'positive control: a live authority enters one transaction');
        const expired = mintTenantAuthority(
          { tenantId: KS_TENANT_ID, purpose: 'test' },
          Date.now() - TEST_LIFETIME_MS - 1_000
        );
        await assert.rejects(
          withTenantAuthority(expired, async () => undefined),
          /Expired tenant authority/u
        );
        assert.equal(entered, 1, 'the expired authority was refused before any transaction');
      } finally {
        dbRls.transaction = original;
      }
    });

    await t.test('a foreign authority changes nothing and failures roll back', async () => {
      const changed = await withTenantAuthority(authorityFor(MK_TENANT_ID, 'staff'), tx =>
        tx
          .update(claimMessages)
          .set({ content: 'tampered' })
          .where(eq(claimMessages.id, ks.messageId))
          .returning({ id: claimMessages.id })
      );
      assert.deepEqual(changed, []);

      const messageId = fixture.newId('s8rls_authority_rolled_back');
      fixture.extraMessageIds.push(messageId);
      await assert.rejects(
        withTenantAuthority(authorityFor(KS_TENANT_ID, 'staff'), async tx => {
          await tx.insert(claimMessages).values({
            id: messageId,
            tenantId: KS_TENANT_ID,
            claimId: ks.claimId,
            senderId: ks.userId,
            content: 'rolled back',
          });
          const updated = await tx
            .update(claimMessages)
            .set({ content: 'rolled back' })
            .where(eq(claimMessages.id, ks.messageId))
            .returning({ content: claimMessages.content });
          assert.deepEqual(updated, [{ content: 'rolled back' }], 'applied in-transaction');
          throw new Error('abort after writes');
        }),
        /abort after writes/u
      );
      assert.equal(await adminMessage(messageId), undefined);
      assert.equal((await adminMessage(ks.messageId))?.content, `original ${KS_TENANT_ID}`);
    });
  } finally {
    await session.close();
  }
});
