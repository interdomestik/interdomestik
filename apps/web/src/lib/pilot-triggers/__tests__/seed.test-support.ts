import { expect, vi } from 'vitest';
import {
  paymentPortTestSession,
  runtimeRole,
  withPaymentPortDatabase,
  type PaymentPortDatabase,
} from '../../../../../../packages/database/test/exchange-rates.fixture';
import {
  insertFixtureLeadSale,
  insertLinkedCashAttempt,
} from '../../../../../../packages/database/test/linked-cash-sale.fixture';

export type Admin = PaymentPortDatabase['admin'];
export const MK = 'tenant_mk';
export const KS = 'tenant_ks';

const mailbox = (name: string) => `${name}@example.test`;

/** Exactly the runtime grants of the application: the provisioner of the migrations applies them. */
async function grantTriggerAccess(admin: Admin) {
  await admin`select public.interdomestik_apply_runtime_grants(${runtimeRole}::name)`;
}

export async function addUser(admin: Admin, id: string, tenantId: string, role: string) {
  await admin`insert into "user" (id, tenant_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${id}, ${tenantId}, ${role}, 'Synthetic', ${mailbox(id)}, true, now(), now())`;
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

export const sessionOf = (userId: string, tenantId: string, role: string) =>
  paymentPortTestSession(tenantId, userId, role);

type Sale = { price: number; currency: string; soldAt: Date };
type Payment = {
  method: 'card' | 'cash';
  recorder?: string;
  verifier?: string;
  transaction?: string;
  /** In minor units of the euro, as a payment from before the sale link stores it. */
  amount?: number;
  /** The recorded sale, by default of the amount paid; null leaves the sale out. */
  sale?: Partial<Sale> | null;
};
type Membership = {
  name: string;
  status?: string;
  endsInDays?: number;
  provider?: { subscriptionId: string; eventId: string };
  payment?: Payment;
};

const RATE = 61.5;
const THREE_HOURS_MS = 3 * 3_600_000;

/** A stored sale to a lead. The offer behind it is not part of these proofs, so its guards are off. */
async function addSale(
  admin: Admin,
  { tenantId, agentId }: { tenantId: string; agentId: string },
  name: string,
  { price, currency, soldAt }: Sale
) {
  const amountMkd = Math.round((price * RATE) / 100) * 100;
  await admin.begin(async tx => {
    await tx`set local session_replication_role = 'replica'`;
    await tx`insert into membership_sales (id, tenant_id, kind, plan_version_id, plan_id, legal_entity_id,
        price_currency, price_minor, list_price_minor, plan_tier, plan_members_included, governing_law,
        terms_version, rate_id, rate_book_id, rate, rate_base, rate_quote, rate_effective_on,
        amount_mkd_minor, channel, sold_by, sold_at, sold_on, due_on, operation_key, request_hash,
        buyer_kind, lead_id)
      values (${'sale-' + name}, ${tenantId}, 'individual', 'version', 'standard', 'entity',
        ${currency}, ${price}, ${price}, 'standard', 1, 'MK',
        'v1', 'rate', 'book', ${RATE}, 'EUR', 'MKD', '2026-01-07',
        ${amountMkd}, 'cash', ${agentId}, ${soldAt.toISOString()}, '2026-01-07', '2026-01-07',
        ${'operation-' + name}, repeat('0', 64), 'lead', ${'lead-' + name})`;
  });
}

type Scope = { tenantId: string; agentId: string; branchId: string };

/** The converted lead a member came from. */
async function addLead(
  admin: Admin,
  { tenantId, agentId, branchId }: Scope,
  leadId: string,
  memberId: string
) {
  await admin`insert into member_leads (id, tenant_id, branch_id, agent_id, first_name, last_name, email, phone,
      status, consent_notice_version, consent_captured_at, consent_captured_by, capture_channel,
      converted_user_id, updated_at)
    values (${leadId}, ${tenantId}, ${branchId}, ${agentId}, 'Synthetic', 'Lead',
      ${mailbox(leadId)}, '+38900000000', 'converted', 'lead-notice-v1', now(), ${agentId},
      'agent_assisted', ${memberId}, now())`;
}

async function addMakerRecord(admin: Admin, tenantId: string, attemptId: string, maker: string) {
  await admin`insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id)
    values (${`lead.cash_attempt_created:${attemptId}`}, ${tenantId}, ${maker}, 'agent',
      'lead.cash_attempt_created', 'payment_attempt', ${attemptId})`;
}

/** A plan of a given price. Each sale below names its plan, so the sales stay apart. */
export async function addPricedPlan(admin: Admin, tenantId: string, id: string, price: number) {
  await admin`insert into membership_plans (id, tenant_id, name, tier, price, updated_at)
    values (${id}, ${tenantId}, 'Synthetic plan', 'basic', ${price}, now())`;
}

/** One more recorded sale of a member, through the guards of the database and without a payment. */
export async function addSaleOfMember(
  admin: Admin,
  scope: Scope,
  { name, memberId, planId }: { name: string; memberId: string; planId: string }
) {
  await addLead(admin, scope, `lead-${name}`, memberId);
  return insertFixtureLeadSale(admin, `lead-${name}`, { planId });
}

/** A member as the conversion of a verified cash sale leaves it: nothing here bypasses a guard. */
export async function addSoldMember(
  admin: Admin,
  scope: Scope,
  { name, planId, verifier }: { name: string; planId: string; verifier: string }
) {
  const memberId = `member-${name}`;
  const attemptId = `attempt-${name}`;
  await addUser(admin, memberId, scope.tenantId, 'member');
  await addLead(admin, scope, `lead-${name}`, memberId);
  const sale = await insertLinkedCashAttempt(admin, {
    attemptId,
    leadId: `lead-${name}`,
    planId,
    status: 'succeeded',
    verifiedBy: verifier,
  });
  await addMakerRecord(admin, scope.tenantId, attemptId, scope.agentId);
  const subscriptionId = `sub_sale_${sale.saleId}`;
  await admin`insert into subscriptions (id, tenant_id, user_id, status, plan_id,
      current_period_start, current_period_end)
    values (${subscriptionId}, ${scope.tenantId}, ${memberId}, 'active', 'basic', now(),
      now() + interval '365 days')`;
  return { ...sale, memberId, subscriptionId };
}

/** One member with a subscription row and, where given, the payment of the lead it came from. */
export async function addMembership(
  admin: Admin,
  scope: Scope,
  { name, status = 'active', endsInDays = 365, provider, payment }: Membership
) {
  const { tenantId } = scope;
  const memberId = `member-${name}`;
  const subscriptionId = `sub-${name}`;
  await addUser(admin, memberId, tenantId, 'member');
  await admin`insert into subscriptions (id, tenant_id, user_id, status, plan_id, provider_subscription_id,
      provider_event_id, provider_event_occurred_at, current_period_start, current_period_end)
    values (${subscriptionId}, ${tenantId}, ${memberId}, ${status}, 'standard',
      ${provider?.subscriptionId ?? null}, ${provider?.eventId ?? null},
      ${provider ? new Date().toISOString() : null}, now(), now() + make_interval(days => ${endsInDays}))`;
  if (!payment) return;
  const { amount = 5000, sale = {} } = payment;
  const leadId = `lead-${name}`;
  const attemptId = `attempt-${name}`;
  await addLead(admin, scope, leadId, memberId);
  await admin`insert into lead_payment_attempts (id, tenant_id, lead_id, method, status, amount,
      paddle_transaction_id, verified_by, verified_at, updated_at)
    values (${attemptId}, ${tenantId}, ${leadId}, ${payment.method}, 'succeeded', ${amount},
      ${payment.transaction ?? null}, ${payment.verifier ?? null},
      ${payment.verifier ? new Date().toISOString() : null}, now())`;
  if (sale) {
    const soldAt = new Date(Date.now() - THREE_HOURS_MS);
    await addSale(admin, scope, name, { price: amount, currency: 'EUR', soldAt, ...sale });
  }
  if (!payment.recorder) return;
  await addMakerRecord(admin, tenantId, attemptId, payment.recorder);
}

export async function setNewSales(admin: Admin, tenantId: string, open: boolean, changedAt: Date) {
  await admin`insert into tenant_settings (id, tenant_id, category, key, value, updated_at)
    values (${'new-sales-' + tenantId}, ${tenantId}, 'pilot', 'new_sales',
      ${JSON.stringify({ enabled: open, revision: 1 })}::text::jsonb,
      ${changedAt.toISOString()})`;
}

export async function closeNewSales(tenantId: string, adminId: string, expectedRevision: number) {
  const { changePilotSwitch } = await import('@interdomestik/database/pilot-switch');
  const { withTenantAuthority } = await import('@interdomestik/database/tenant-authority-context');
  const authority = sessionOf(adminId, tenantId, 'tenant_admin');
  const change = { key: 'new_sales', enabled: false, expectedRevision, reason: 'proof' } as const;
  const result = await withTenantAuthority(authority, tx =>
    changePilotSwitch(tx, authority, change)
  );
  expect(result).toMatchObject({ ok: true, switch: { state: 'closed' } });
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

/**
 * The hosted database lane names its server only in DATABASE_URL. The proof changes a role of the
 * whole server, so it takes that name only for the disposable CI service that `db-lanes/run.mjs`
 * accepts as well.
 */
function disposableLaneUrl(): string | undefined {
  const { CI, DATABASE_URL, REQUIRE_RLS_COVERAGE } = process.env;
  const disposable = 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test';
  const inLane = CI === 'true' && REQUIRE_RLS_COVERAGE === '1' && DATABASE_URL === disposable;
  return inLane ? DATABASE_URL : undefined;
}

/** Runs the proof on a scratch database, as the restricted runtime login. */
export async function withTriggerDatabase(prove: (admin: Admin) => Promise<void>, connections = 1) {
  const adminUrl = process.env.E2E_DATABASE_URL ?? disposableLaneUrl();
  if (!adminUrl) throw new Error('E2E_DATABASE_URL is required for the pilot trigger proof');
  vi.stubEnv('DATABASE_URL', adminUrl);
  try {
    await withPaymentPortDatabase(
      async ({ admin }) => {
        await grantTriggerAccess(admin);
        await prove(admin);
      },
      undefined,
      connections
    );
  } finally {
    vi.unstubAllEnvs();
  }
}

/** The same database for the tests of one file: the pools of the application are made only once. */
export function openTriggerDatabase(connections: number) {
  let release = () => {};
  const released = new Promise<void>(resolve => {
    release = resolve;
  });
  return new Promise<{ admin: Admin; close: () => Promise<void> }>((resolve, reject) => {
    const finished = withTriggerDatabase(admin => {
      const close = () => {
        release();
        return finished;
      };
      resolve({ admin, close });
      return released;
    }, connections);
    finished.catch(reject);
  });
}
