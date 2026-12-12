import { overlap } from './pool-proof.fixture';
import assert from 'node:assert/strict';
import test from 'node:test';

import { eq, inArray, sql } from 'drizzle-orm';

import { claimMessages } from '../src/schema';
import type { TenantTransaction } from '../src/tenant';
import type { TenantAuthority } from '../src/tenant-authority';

import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

overlap('tenant-authority-overlap.rls', 4);

const POOL_SIZE = 4;
const CONTEXTS = 12;

// A principal role per context, plus null for a principal-free (system) authority.
const PRINCIPAL_ROLES = ['staff', 'agent', 'admin', null] as const;

class DeliberateAbort extends Error {}

type Gucs = { pid: number; tenant: string | null; access: string | null; role: string | null };
type Observation = { expected: Omit<Gucs, 'pid'>; gucs?: Gucs; seen: string[] };

const GUC_PROBE = sql`
  select pg_backend_pid() as pid,
    nullif(current_setting('app.current_tenant_id', true), '') as tenant,
    nullif(current_setting('app.current_access_tenant_id', true), '') as access,
    nullif(current_setting('app.user_role', true), '') as role`;

const withoutPid = (row: Gucs | undefined): Omit<Gucs, 'pid'> | undefined =>
  row && { tenant: row.tenant, access: row.access, role: row.role };

// Plan070 §4: the isolation U2-b proves for withTenantContext, proved through the entry the
// application calls. Transactions below are opened by withTenantAuthority with registered tokens
// on the restricted LOGIN role, so the descriptor alone decides tenant, access tenant and role.
test('withTenantAuthority confines the restricted role under concurrency, expiry and rollback', async t => {
  const session = await openS8RestrictedSession(t, { DB_MAX_CONNECTIONS: String(POOL_SIZE) });
  if (!session) return;
  const { fixture, dbRls } = session;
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
  try {
    const [{ withTenantAuthority }, { mintTestTenantAuthority }] = await Promise.all([
      import('../src/tenant-authority-context'),
      import('../src/testing/tenant-authority'),
    ]);
    const authorityFor = (tenantId: string, role: string | null): TenantAuthority =>
      role === null
        ? mintTestTenantAuthority(tenantId)
        : mintTestTenantAuthority(tenantId, { userId: ks.userId, role });

    await t.test(
      'overlapping authorities never observe each other and reset on release',
      async () => {
        const observed: Observation[] = [];
        let active = 0;
        let maxActive = 0;
        const settled = await Promise.allSettled(
          Array.from({ length: CONTEXTS }, (_, index) => {
            const tenant = index % 2 ? MK_TENANT_ID : KS_TENANT_ID;
            const principalRole = PRINCIPAL_ROLES[index % PRINCIPAL_ROLES.length] ?? null;
            const expected = { tenant, access: tenant, role: principalRole ?? 'system' };
            return withTenantAuthority(authorityFor(tenant, principalRole), async tx => {
              const gucs = await gucsOf(tx);
              active += 1;
              maxActive = Math.max(maxActive, active);
              await tx.execute(sql`select pg_sleep(0.05)`);
              active -= 1;
              observed.push({ expected, gucs, seen: await messageTenants(tx) });
              // Every third transaction aborts after reading, so rollbacks share the pool too.
              if (index % 3 === 2) throw new DeliberateAbort();
            });
          })
        );
        const rejected = settled.flatMap(r => (r.status === 'rejected' ? [r.reason] : []));
        assert.deepEqual(
          rejected.filter(reason => !(reason instanceof DeliberateAbort)),
          [],
          'only the deliberate aborts rejected'
        );
        assert.equal(rejected.length, CONTEXTS / 3);
        assert.equal(
          observed.length,
          CONTEXTS,
          'every transaction, committed or aborted, reported'
        );
        assert.ok(maxActive > 1, 'transactions were inside the database at the same time');
        for (const row of observed) {
          assert.deepEqual(
            { gucs: withoutPid(row.gucs), seen: row.seen },
            { gucs: row.expected, seen: [row.expected.tenant] }
          );
        }
        const used = new Set(observed.map(row => row.gucs?.pid));
        assert.ok(used.size <= POOL_SIZE, 'the pinned pool forced connection reuse');

        // Each probe holds its connection, so concurrent probes cover every pooled backend.
        // allSettled drains every probe before asserting, so no transaction outlives this case.
        const probes = await Promise.allSettled(
          Array.from({ length: POOL_SIZE * 3 }, () =>
            dbRls.transaction(async tx => {
              const row = await gucsOf(tx);
              await tx.execute(sql`select pg_sleep(0.05)`);
              return row;
            })
          )
        );
        assert.deepEqual(
          probes.flatMap(probe => (probe.status === 'rejected' ? [probe.reason] : [])),
          [],
          'every reset probe completed'
        );
        const released = probes.map(probe =>
          probe.status === 'fulfilled' ? probe.value : undefined
        );
        assert.ok(released.every(Boolean), 'every probe returned a row');
        const probed = new Set(released.map(row => row?.pid));
        for (const pid of used)
          assert.ok(probed.has(pid), `backend ${pid} was probed after release`);
        for (const row of released) {
          assert.deepEqual(withoutPid(row), { tenant: null, access: null, role: null });
        }
      }
    );
  } finally {
    await session.close();
  }
});
