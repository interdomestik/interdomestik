import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { expect } from 'vitest';
import type { DeliveryPage } from '@interdomestik/domain-communications/notification-deliveries';
import { ROLES } from '@interdomestik/shared-auth';
import {
  paymentPortTestScheduledAuthority,
  paymentPortTestSession,
  type PaymentPortDatabase,
} from '../../../../database/test/exchange-rates.fixture';
import {
  insert,
  row,
  seedSponsorScope,
  serial,
} from '../../../../database/test/sponsor-test-fixture';

export async function proveSponsorReaders({ admin }: PaymentPortDatabase) {
  const { listRenewalNoticesNeedingAttention, projectBillingDeliveries } =
    await import('../../renewal-notices');
  const local = await seedSponsorScope(admin);
  const foreign = await seedSponsorScope(admin);
  const createdAt = '2026-12-01T08:00:00.123456Z';
  const newer = '2026-12-01T08:00:00.123999Z';
  type Scope = typeof local;
  const fixture = async (
    scope: Scope,
    id: string,
    kind: string,
    state: string,
    times = createdAt,
    attempts = 2,
    lastErrorCode: string | null = null
  ) => {
    await insert(admin, 'sponsor_mail_outbox', {
      ...row(scope, 'sponsor_mail_outbox'),
      id,
      idempotency_key: id,
      kind,
      state,
      attempts,
      created_at: times,
      terminal_at: state === 'dispatching' ? null : createdAt,
      lease_until: state === 'dispatching' ? '2000-01-01T00:00:00Z' : null,
      last_error_code: lastErrorCode,
    });
  };
  const rows: Array<Parameters<typeof fixture>> = [
    [local, 'company-z', 'renewal_notice', 'unconfirmed', createdAt, 2, 'entry_revoked'],
    [local, 'company-skip', 'renewal_notice', 'skipped', newer, 1, 'entry_revoked'],
    [local, 'company-y', 'renewal_notice', 'dispatching'],
    [local, 'sponsor-z', 'activation', 'unconfirmed'],
    [local, 'sponsor-new', 'activation', 'failed', newer, 2, 'smtp_pre_acceptance'],
    [local, 'company-new', 'renewal_notice', 'failed', newer, 2, 'smtp_pre_acceptance'],
    [foreign, 'foreign-z', 'activation', 'unconfirmed', newer],
    [foreign, 'foreign-company', 'renewal_notice', 'unconfirmed', newer],
  ];
  await serial(rows, args => fixture(...args));
  await admin`update sponsor_mail_outbox set state = 'dispatching', lease_until = clock_timestamp() + interval '5 minutes',
    created_at = ${newer} where id = ${local.sponsor_mail_outbox}`;

  const project = (
    page: DeliveryPage,
    role: string = ROLES.tenant_admin,
    access = local.tenant
  ) => {
    const authority = paymentPortTestSession(local.tenant, local.staff, role, null, access);
    return withTenantAuthority(authority, tx => projectBillingDeliveries(tx, authority, page));
  };
  const held = { status: 'unconfirmed', limit: 1 } as const;
  const first = await project(held);
  const company = first.find(item => item.rank === 5);
  expect(company).toMatchObject({
    id: 'company-z',
    kind: 'company_renewal',
    createdAt,
    attempts: 2,
    cause: 'acceptance_unknown',
    redrive: false,
  });
  expect(first.map(item => item.id)).toEqual(['sponsor-z', 'company-z', 'company-y']);
  const allHeld = await project({ ...held, limit: 10 });
  expect(allHeld.map(item => item.id)).not.toContain('company-skip');
  const cursor = { status: held.status, rank: 5, id: 'company-z', createdAt } as const;
  expect(await project({ ...held, cursor })).toMatchObject([
    { id: 'sponsor-z', rank: 3, createdAt },
    { id: 'company-y', rank: 5, createdAt, cause: 'finish_missing' },
  ]);
  expect(await project({ status: 'failed', limit: 1 })).toMatchObject([
    { id: 'sponsor-new', rank: 3, cause: 'provider_refused' },
    { id: 'company-new', rank: 5, cause: 'provider_refused' },
  ]);
  for (const role of [ROLES.tenant_admin, ROLES.admin, ROLES.super_admin]) {
    expect(await project(held, role, foreign.tenant)).toMatchObject([{ id: 'foreign-z', rank: 3 }]);
  }
  for (const role of [
    ROLES.staff,
    ROLES.member,
    ROLES.agent,
    ROLES.branch_manager,
    ROLES.auditor,
    ROLES.global_support,
  ]) {
    await expect(project(held, role)).rejects.toThrow('administrator session');
  }
  const scheduler = paymentPortTestScheduledAuthority(local.tenant);
  await expect(
    withTenantAuthority(scheduler, tx => projectBillingDeliveries(tx, scheduler, held))
  ).rejects.toThrow('administrator session');

  const staff = paymentPortTestSession(local.tenant, local.staff, 'staff');
  const attention = await listRenewalNoticesNeedingAttention(staff);
  expect(attention.map(item => item.id)).not.toContain('company-skip');
  expect(attention).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: 'company-new',
        kind: 'failed',
        lastErrorCode: 'provider_refused',
        provenNotSent: true,
      }),
      expect.objectContaining({
        id: 'company-z',
        kind: 'needs_reconciliation',
        source: 'company',
        attempts: 2,
        lastErrorCode: 'acceptance_unknown',
        provenNotSent: false,
      }),
      expect.objectContaining({
        id: 'company-y',
        kind: 'needs_reconciliation',
        lastErrorCode: 'finish_missing',
        provenNotSent: false,
      }),
    ])
  );
}
