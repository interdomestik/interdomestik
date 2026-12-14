import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '@interdomestik/database/schema';
import {
  openDisposableClient,
  assertDisposableUrl,
} from '../../../../../packages/database/src/disposable-client';
import type { seedPilotSalesTenant } from '../__tests__/pilot-sales.contract-test-support';

const { auditLog, notifications, notificationPreviewRestrictions: flags } = schema;
export const version = '2026-01-02 00:00:00.123456';
type Fixture = Awaited<ReturnType<typeof seedPilotSalesTenant>>;
type Owner = Parameters<typeof seedPilotSalesTenant>[0];

// The staff selector also runs on Z620 task databases. Its run token alone does
// not distinguish them from an arbitrary loopback database.
export function cashFixtureUrl() {
  const url = process.env.E2E_DATABASE_URL!;
  assertDisposableUrl(url);
  const { hostname, port, pathname } = new URL(url);
  const staffTarget =
    pathname === '/interdomestik_test' ||
    (port === '54322' && pathname === '/postgres') ||
    /^\/interdomestik_ci_[a-z0-9_]{1,46}$/u.test(pathname);
  if (hostname !== '127.0.0.1' || !staffTarget)
    throw new Error('Cash proof requires a staff test or Z620 task database');
  expect(process.env.S8_STAFF_DETAIL_RUN_TOKEN).toMatch(/^[a-f0-9]{16}$/);
  return url;
}

export function useCashDatabase(ready: (owner: Owner) => void) {
  let close: () => Promise<void>;
  beforeAll(async () => {
    const url = cashFixtureUrl();
    const runtime = new URL(process.env.DATABASE_URL_RLS!);
    assertDisposableUrl(runtime.href);
    expect(runtime.host).toBe(new URL(url).host);
    expect(runtime.pathname).toBe(new URL(url).pathname);
    expect(runtime.username).not.toBe(new URL(url).username);
    vi.stubEnv('DATABASE_URL', url);
    const client = openDisposableClient(url, { applicationName: 'cash_owner' });
    const owner = drizzle(client, { schema });
    const { dbAdmin, dbRls, assertRlsConnectionRoleReady } =
      await import('@interdomestik/database/db');
    close = async () => {
      await Promise.all([client.end(), dbAdmin.$client.end(), dbRls.$client.end()]);
    };
    await assertRlsConnectionRoleReady();
    ready(owner);
  });
  afterAll(async () => {
    await close?.();
    vi.unstubAllEnvs();
  });
}

export async function display(f: Fixture, attemptId: string) {
  const { getVerificationRequestDetails } =
    await import('@/features/admin/verification/server/queries/get-details');
  const detail = await getVerificationRequestDetails(
    {
      tenantId: f.tenantId,
      userRole: 'staff',
      scope: { branchId: f.branchId },
      authority: f.staffAuthority,
    },
    attemptId
  );
  expect(detail?.id).toBe(attemptId);
  return detail!.observedVersion;
}
export const intent = (attemptId: string, observedVersion = version) => ({
  attemptId,
  observedVersion,
  key: randomUUID(),
  decision: 'needs_info',
  note: '  Clarify <amount>  ',
});
export const submit = async (input: unknown) =>
  (await import('@/features/admin/verification/actions/verification')).verifyCashAttemptAction(
    input
  );

// Leave the inbox parent intact. Only the matching restriction gets an orphan
// ID at parameter binding, so PostgreSQL rejects the writer's real INSERT.
export async function withRestrictionFault<T>(id: string, run: () => Promise<T>) {
  const encode = flags.notificationId.mapToDriverValue.bind(flags.notificationId);
  const spy = vi
    .spyOn(flags.notificationId, 'mapToDriverValue')
    .mockImplementation(value => encode(value === id ? `missing-${id}` : value));
  try {
    const result = await run();
    expect(spy).toHaveBeenCalledWith(id);
    return result;
  } finally {
    spy.mockRestore();
  }
}

export async function terminateCashBackend(owner: Owner, pid: number) {
  const [ended] = await owner.execute<{ ended: boolean }>(sql`
    select pg_terminate_backend(pid, 2000) as ended from pg_stat_activity
    where pid = ${pid} and datname = current_database()
      and usename = ${new URL(process.env.DATABASE_URL_RLS!).username}
      and state = 'idle in transaction'`);
  return ended?.ended === true;
}

export async function effects(owner: Owner, f: Fixture, count: number) {
  const rows = await owner
    .select()
    .from(notifications)
    .where(eq(notifications.tenantId, f.tenantId));
  const restrictions = await owner.select().from(flags).where(eq(flags.tenantId, f.tenantId));
  const audits = await owner
    .select()
    .from(auditLog)
    .where(
      and(eq(auditLog.tenantId, f.tenantId), eq(auditLog.action, 'VERIFY_PAYMENT_NEEDS_INFO'))
    );
  expect(rows).toHaveLength(count);
  expect(audits).toHaveLength(count);
  expect(restrictions).toHaveLength(count);
  for (const row of rows) {
    expect(row).toMatchObject({
      userId: f.agentId,
      type: 'payment_verification_update',
      actionUrl: '/agent/leads',
      title: 'Weitere Zahlungsinformationen benötigt',
    });
    expect(row.content).not.toContain('Clarify');
    expect(restrictions).toContainEqual({
      tenantId: f.tenantId,
      notificationId: row.id,
      restricted: true,
    });
  }
  return audits;
}
