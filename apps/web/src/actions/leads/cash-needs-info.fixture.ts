import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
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

export function useCashDatabase(ready: (owner: Owner) => void) {
  let close: () => Promise<void>;
  beforeAll(async () => {
    expect(process.env.S8_STAFF_DETAIL_RUN_TOKEN).toMatch(/^[a-f0-9]{16}$/);
    const url = process.env.E2E_DATABASE_URL!;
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
