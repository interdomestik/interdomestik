import { vi } from 'vitest';
import type { AuthorizedSession } from '@/lib/tenant-authority.server';
import {
  paymentPortTestSession,
  runtimeRole,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../../../../packages/database/test/exchange-rates.fixture';

export type Admin = PaymentPortDatabase['admin'];
export const MK = 'tenant_mk';
export const KS = 'tenant_ks';

/** Exactly the runtime grants of the application: the provisioner of the migrations applies them. */
async function grantTriggerAccess(admin: Admin) {
  await admin`select public.interdomestik_apply_runtime_grants(${runtimeRole}::name)`;
}

export async function addUser(admin: Admin, id: string, tenantId: string, role: string) {
  await admin`insert into "user" (id, tenant_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${id}, ${tenantId}, ${role}, 'Synthetic', ${`${id}@example.test`}, true, now(), now())`;
}

export async function addCase(
  admin: Admin,
  row: { id: string; tenantId: string; memberId: string; staffId?: string; accessTenantId?: string }
) {
  await admin`insert into claim (id, tenant_id, access_tenant_id, "userId", "staffId", title, category,
      "companyName", case_lifecycle_state)
    values (${row.id}, ${row.tenantId}, ${row.accessTenantId ?? null}, ${row.memberId},
      ${row.staffId ?? null}, 'Synthetic case', 'property', 'Synthetic insurer', 'submitted')`;
}

export function sessionOf(userId: string, tenantId: string, role: string): AuthorizedSession {
  return {
    session: { user: { id: userId, tenantId, role } } as AuthorizedSession['session'],
    authority: paymentPortTestSession(tenantId, userId, role),
  };
}

type Payment = {
  method: 'card' | 'cash';
  recorder?: string;
  verifier?: string;
  transaction?: string;
};
type Membership = {
  name: string;
  status?: string;
  endsInDays?: number;
  provider?: { subscriptionId: string; eventId: string };
  payment?: Payment;
};

/** One member with a subscription row and, where given, the payment of the lead it came from. */
export async function addMembership(
  admin: Admin,
  scope: { tenantId: string; agentId: string; branchId: string },
  { name, status = 'active', endsInDays = 365, provider, payment }: Membership
) {
  const { tenantId, agentId, branchId } = scope;
  const memberId = `member-${name}`;
  await addUser(admin, memberId, tenantId, 'member');
  await admin`insert into subscriptions (id, tenant_id, user_id, status, plan_id, provider_subscription_id,
      provider_event_id, provider_event_occurred_at, current_period_start, current_period_end)
    values (${`sub-${name}`}, ${tenantId}, ${memberId}, ${status}, 'standard',
      ${provider?.subscriptionId ?? null}, ${provider?.eventId ?? null},
      ${provider ? new Date().toISOString() : null}, now(), now() + make_interval(days => ${endsInDays}))`;
  if (!payment) return;
  await admin`insert into member_leads (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone,
      status, consent_notice_version, consent_captured_at, consent_captured_by, capture_channel,
      converted_user_id, updated_at)
    values (${`lead-${name}`}, ${tenantId}, ${branchId}, ${agentId}, 'Synthetic', 'Lead',
      ${`lead-${name}@example.test`}, '+38900000000', 'converted', 'lead-notice-v1', now(), ${agentId},
      'agent_assisted', ${memberId}, now())`;
  await admin`insert into lead_payment_attempts (id, tenant_id, lead_id, method, status, amount,
      paddle_transaction_id, verified_by, verified_at, updated_at)
    values (${`attempt-${name}`}, ${tenantId}, ${`lead-${name}`}, ${payment.method}, 'succeeded', 5000,
      ${payment.transaction ?? null}, ${payment.verifier ?? null},
      ${payment.verifier ? new Date().toISOString() : null}, now())`;
  if (!payment.recorder) return;
  await admin`insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id)
    values (${`lead.cash_attempt_created:attempt-${name}`}, ${tenantId}, ${payment.recorder}, 'agent',
      'lead.cash_attempt_created', 'payment_attempt', ${`attempt-${name}`})`;
}

export async function setNewSales(admin: Admin, tenantId: string, open: boolean, changedAt: Date) {
  await admin`insert into tenant_settings (id, tenant_id, category, key, value, updated_at)
    values (${`new-sales-${tenantId}`}, ${tenantId}, 'pilot', 'new_sales',
      ${JSON.stringify({ enabled: open, revision: 1 })}::text::jsonb,
      ${changedAt.toISOString()})`;
}

export type AuditRow = {
  id: string;
  tenant_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, unknown>;
};
export function auditRows(admin: Admin, action: string) {
  return admin<AuditRow[]>`select id, tenant_id, actor_id, action, entity_type, entity_id, metadata
    from audit_log where action = ${action} order by tenant_id, entity_id`;
}

/** Runs the proof on a scratch database, as the restricted runtime login, one connection. */
export async function withTriggerDatabase(prove: (admin: Admin) => Promise<void>) {
  const adminUrl = process.env.E2E_DATABASE_URL;
  if (!adminUrl) throw new Error('E2E_DATABASE_URL is required for the pilot trigger proof');
  vi.stubEnv('DATABASE_URL', adminUrl);
  try {
    await withPaymentPortDatabase(
      async ({ admin }) => {
        await grantTriggerAccess(admin);
        await prove(admin);
      },
      undefined,
      1
    );
  } finally {
    vi.unstubAllEnvs();
  }
}
