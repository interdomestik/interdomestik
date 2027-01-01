import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { sponsorMailOutbox } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { listRenewalNoticesNeedingAttention } from '@interdomestik/domain-membership-billing/renewal-notices';
import { ROLES } from '@interdomestik/shared-auth';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, expect, it, vi } from 'vitest';
import { listFailedNotificationDeliveries } from './notification-deliveries';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), transact: vi.fn() }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: vi.fn() }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.transact,
}));
vi.mock('@interdomestik/domain-communications/notification-deliveries', async original => ({
  ...(await original<object>()),
  projectClaimDeliveries: () => [],
  projectDeliveryOutcomes: () => [],
}));
const heldPage = { status: 'unconfirmed', limit: 1 } as const;
const createdAt = '2026-12-01T08:00:00.123456Z';
const home = STAFF_A.tenantId;
const foreign = 'tenant-b';
const fixture = [
  { id: 'other-tenant', tenant: foreign, kind: 'activation', state: 'unconfirmed' },
  { id: 'live', tenant: home, kind: 'activation', state: 'dispatching', live: true },
  { id: 'renewal', tenant: home, kind: 'renewal_notice', state: 'unconfirmed' },
  { id: 'sponsor', tenant: home, kind: 'activation', state: 'dispatching' },
  { id: 'migrated', tenant: home, kind: 'renewal_notice', state: 'unconfirmed' },
  { id: 'proved', tenant: home, kind: 'renewal_notice', state: 'failed' },
  { id: 'expired', tenant: home, kind: 'renewal_notice', state: 'dispatching' },
];
function readRows(table: unknown, { sql, params }: ReturnType<PgDialect['sqlToQuery']>) {
  if (table !== sponsorMailOutbox) return [];
  expect(sql).toMatch(/"tenant_id" = \$1 and "sponsor_mail_outbox"\."kind" (?:<>|=) \$2/u);
  const company = sql.includes('"kind" =');
  expect(params[1]).toBe('renewal_notice');
  const states = params
    .slice(2)
    .filter(value => ['failed', 'unconfirmed', 'dispatching'].includes(String(value)));
  expect(states.length).toBeGreaterThan(0);
  if (states.includes('dispatching'))
    expect(sql).toMatch(/lease_until.* <= statement_timestamp\(\)/u);
  return fixture
    .filter(
      row =>
        row.tenant === params[0] &&
        !row.live &&
        (row.kind === 'renewal_notice') === company &&
        states.includes(row.state)
    )
    .map(row => ({
      ...row,
      createdAt,
      end: '2026-12-10T00:00:00Z',
      code: 'smtp_pre_acceptance',
      lastErrorCode: 'smtp_pre_acceptance',
    }));
}
const query = vi.fn(readRows);
const tx = {
  select: () => ({
    from: (table: unknown) => {
      const builder = {
        innerJoin: () => builder,
        where: (predicate: Parameters<PgDialect['sqlToQuery']>[0]) => {
          const rows = query(table, new PgDialect().sqlToQuery(predicate));
          return { orderBy: () => ({ limit: (n: number) => Promise.resolve(rows.slice(0, n)) }) };
        },
      };
      return builder;
    },
  }),
};
function session(role: string | null = ROLES.tenant_admin, accessTenantId: string = home) {
  const branchId = 'branch-a';
  const { session } = authorizedSession({ ...STAFF_A, role, branchId });
  const authority = mintTestTenantAuthority(home, {
    role,
    branchId,
    accessTenantId,
    userId: STAFF_A.id,
    purpose: 'session',
  });
  mocks.authorize.mockResolvedValue({ session, authority });
  return authority;
}

beforeEach(() => {
  vi.clearAllMocks();
  query.mockImplementation(readRows);
  mocks.transact.mockImplementation((_authority, work) => work(tx));
});
const nonAdminRoles = [
  ROLES.member,
  ROLES.staff,
  ROLES.agent,
  ROLES.branch_manager,
  ROLES.auditor,
  ROLES.global_support,
];
it.each(nonAdminRoles)('denies %s before opening a transaction', async role => {
  session(role);
  await expect(listFailedNotificationDeliveries(heldPage)).resolves.toHaveProperty(
    'code',
    'FORBIDDEN'
  );
  expect(mocks.transact).not.toHaveBeenCalled();
});

function expectPage(id: string, rank: number, cursor: unknown) {
  return expect(listFailedNotificationDeliveries(heldPage)).resolves.toMatchObject({
    success: true,
    data: { items: [{ id, rank }], cursor },
  });
}

it('shows only access-tenant sponsor work when the tenant administrator is away from home', async () => {
  session(ROLES.tenant_admin, foreign);
  await expectPage('other-tenant', 3, null);
  expect(query).toHaveBeenCalledOnce();
});

it('paginates the held view by full timestamp and rank while keeping migrated holds out of Failed', async () => {
  session();
  const cursor = { id: 'renewal', createdAt, rank: 5, status: heldPage.status } as const;
  await expectPage('renewal', 5, cursor);
  query.mockImplementation((table, predicate) => {
    const rows = readRows(table, predicate);
    expect(predicate.params).toContain(createdAt);
    if (predicate.params.includes('renewal')) {
      expect(predicate.sql).toContain('COLLATE "C" <');
      return rows.filter(row => row.id < 'renewal');
    }
    return rows;
  });
  await expect(listFailedNotificationDeliveries({ ...heldPage, cursor })).resolves.toMatchObject({
    success: true,
    data: { items: [{ id: 'migrated', rank: 5, cause: 'acceptance_unknown' }] },
  });
  query.mockImplementation(readRows);
  await expect(
    listFailedNotificationDeliveries({ status: 'failed', limit: 1 })
  ).resolves.toMatchObject({
    success: true,
    data: { items: [{ id: 'proved', rank: 5, cause: 'provider_refused' }], cursor: null },
  });
});

it('preserves staff company failures and classifies company holds separately', async () => {
  const staff = session('staff');
  await expect(listRenewalNoticesNeedingAttention(staff)).resolves.toMatchObject([
    { id: 'renewal', kind: 'needs_reconciliation', lastErrorCode: 'acceptance_unknown' },
    { id: 'migrated', kind: 'needs_reconciliation', lastErrorCode: 'acceptance_unknown' },
    { id: 'proved', kind: 'failed', lastErrorCode: 'provider_refused' },
    { id: 'expired', kind: 'needs_reconciliation', lastErrorCode: 'finish_missing' },
  ]);
  await expect(
    listRenewalNoticesNeedingAttention(session(ROLES.tenant_admin, foreign))
  ).rejects.toThrow();
  for (const role of [
    ...nonAdminRoles.filter(role => role !== ROLES.staff),
    ROLES.admin,
    ROLES.super_admin,
  ]) {
    await expect(listRenewalNoticesNeedingAttention(session(role))).rejects.toThrow();
  }
});

it('offers a fresh read after a billing source fails', async () => {
  session();
  query.mockImplementationOnce(() => {
    throw new Error('billing unavailable');
  });
  await expect(listFailedNotificationDeliveries(heldPage)).resolves.toHaveProperty(
    'success',
    false
  );
  await expect(listFailedNotificationDeliveries(heldPage)).resolves.toHaveProperty('success', true);
});
