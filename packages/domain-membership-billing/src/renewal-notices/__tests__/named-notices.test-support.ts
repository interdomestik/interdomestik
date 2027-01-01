import { randomUUID } from 'node:crypto';
import { insert, row, type Scope } from '../../../../database/test/sponsor-seed.test-support';
import type { Admin } from './renewal-notices.test-support';

export async function seedFailedMember(
  admin: Admin,
  tenant: string,
  member: string,
  subscription: string,
  day: string
) {
  const [{ id }] = await admin<{ id: string }[]>`insert into membership_renewal_notices
    (id, tenant_id, member_user_id, subscription_id, period_end)
    values ('replaced-by-trigger', ${tenant}, ${member}, ${subscription}, ${day}) returning id`;
  const lease = randomUUID();
  await admin`update membership_renewal_notices
    set state = 'claimed', attempts = 1, lease_token = ${lease}, lease_until = now() + interval '10 minutes'
    where id = ${id}`;
  await admin`update membership_renewal_notices
    set state = 'failed', lease_token = null, lease_until = null, finish_lease = ${lease},
        last_error_code = 'smtp_pre_acceptance'
    where id = ${id}`;
  return id;
}

export function seedFailedCompany(admin: Admin, scope: Scope) {
  return insert(admin, 'sponsor_mail_outbox', {
    ...row(scope, 'sponsor_mail_outbox', true),
    kind: 'renewal_notice',
    state: 'failed',
    attempts: 8,
    last_error_code: 'smtp_pre_acceptance',
    terminal_at: '2040-12-21T00:00:00.000Z',
  });
}

export async function readStoredRosterRecipient(admin: Admin, scope: Scope) {
  const [recipient] = await admin`select first_name, last_name, user_id, revoked_at, opted_out_at,
    left_company_at from sponsor_roster_entries
    where tenant_id = ${scope.tenant} and id = ${scope.sponsor_roster_entries}`;
  return recipient;
}
