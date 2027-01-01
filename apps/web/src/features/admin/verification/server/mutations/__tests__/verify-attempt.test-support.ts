import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  selectRows: vi.fn(),
  selectFields: vi.fn(),
  selectWhere: vi.fn(),
  updateWhere: vi.fn(),
  decidedRows: vi.fn(),
  paidRows: vi.fn(),
  insertValues: vi.fn(),
  assertNewSalesOpen: vi.fn(),
  rollback: vi.fn(),
  updates: [] as { table: unknown; values: Record<string, unknown> }[],
  convertLeadToMember: vi.fn(),
  readConvertedLastCoveredDay: vi.fn(),
  notify: vi.fn(),
  send: vi.fn(),
  schedule: vi.fn(),
  inbox: vi.fn(),
  inTransaction: false,
  automated: vi.fn(() => false),
  reserve: vi.fn(),
  readOutcome: vi.fn(),
  authorize: vi.fn(),
  finish: vi.fn(),
  transports: vi.fn(),
  readLocale: vi.fn(),
  findReceipt: vi.fn().mockResolvedValue([]),
}));

vi.mock('@interdomestik/domain-communications/email', () => ({
  sendEmail: hoisted.send,
  sendEmailOutcome: hoisted.send,
  configuredEmailTransports: hoisted.transports,
  isAutomatedEmail: hoisted.automated,
}));
vi.mock('@interdomestik/domain-communications/notification-deliveries', async original => ({
  ...(await original<
    typeof import('@interdomestik/domain-communications/notification-deliveries')
  >()),
  reserveDeliveryOutcome: hoisted.reserve.mockImplementation((_tx, reservation) =>
    Promise.resolve({ inserted: true, reservation })
  ),
  authorizeDeliveryOutcome: hoisted.authorize,
  finishDeliveryOutcome: hoisted.finish.mockResolvedValue({}),
  readDeliveryOutcome: hoisted.readOutcome,
}));
vi.mock('next/server', () => ({ after: hoisted.schedule }));
vi.mock('@interdomestik/domain-communications/payment-notice', async original => ({
  ...(await original<typeof import('@interdomestik/domain-communications/payment-notice')>()),
  enqueuePaymentNotice: hoisted.inbox,
}));
vi.mock('@interdomestik/domain-communications/recipient-locale', async original => ({
  ...(await original<typeof import('@interdomestik/domain-communications/recipient-locale')>()),
  resolveRecipientLocale: hoisted.readLocale.mockResolvedValue('sq'),
}));
vi.mock('@/lib/notifications', () => ({ notifyPaymentVerificationUpdate: hoisted.notify }));
vi.mock('@/lib/member-activation-invite', () => ({
  sendMemberActivationInvite: () => Promise.resolve({ sent: false, reason: 'email_suppressed' }),
}));
vi.mock('@interdomestik/database/pilot-switch', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: hoisted.assertNewSalesOpen,
}));
vi.mock('@interdomestik/domain-leads/convert', () => ({
  convertLeadToMember: hoisted.convertLeadToMember,
  readConvertedLastCoveredDay: hoisted.readConvertedLastCoveredDay,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: async (_authority: unknown, callback: (tx: unknown) => unknown) => {
    hoisted.inTransaction = true;
    try {
      return await callback(createTx());
    } catch (error) {
      hoisted.rollback(error);
      throw error;
    } finally {
      hoisted.inTransaction = false;
    }
  },
}));

import { auditLog } from '@interdomestik/database/schema';
import { memberLeads } from '@interdomestik/database/schema/leads';
import type { ProtectedActionContext } from '@/lib/safe-action';

function createTx() {
  const selectChain = Object.assign(Promise.resolve([]), {
    from: (table: unknown) => (table === auditLog ? { where: hoisted.findReceipt } : selectChain),
    innerJoin: () => selectChain,
    where: hoisted.selectWhere.mockImplementation(() => selectChain),
    limit: () => hoisted.selectRows(),
    for: () => hoisted.selectRows(),
  });
  return {
    select: hoisted.selectFields.mockImplementation(() => selectChain),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (predicate: unknown) => {
          hoisted.updateWhere(table, predicate);
          hoisted.updates.push({ table, values });
          return { returning: table === memberLeads ? hoisted.paidRows : hoisted.decidedRows };
        },
      }),
    }),
    insert: () => ({
      values: hoisted.insertValues.mockImplementation(({ id }) => ({
        returning: () => Promise.resolve([{ id }]),
      })),
    }),
  };
}

function contextFor(role: string, branchId: string | null = null): ProtectedActionContext {
  return {
    tenantId: 'tenant-1',
    userRole: role,
    session: { user: { id: 'staff-1', role, branchId } },
    authority: mintTestTenantAuthority('tenant-1', {
      purpose: 'session',
      userId: 'staff-1',
      role,
      branchId,
    }),
    scope: { branchId: null, actorAgentId: null, attributedAgentId: null },
  } as unknown as ProtectedActionContext;
}
const ctx = contextFor('tenant_admin');

/** `tier`, law and price let the same row answer the locking read of the linked Kosovo sale. */
function row(status: string, leadStatus = 'payment_pending', method = 'cash') {
  return [
    {
      attempt: {
        id: 'att-1',
        leadId: 'lead-1',
        saleId: 'sale-1' as string | null,
        status,
        method,
        amount: 1000,
        currency: 'EUR',
      },
      tier: 'standard',
      governingLaw: 'XK',
      listPriceMinor: 1000n,
      priceCurrency: 'EUR',
      versionToken: '2026-11-23 09:30:00.123456',
      lead: {
        id: 'lead-1',
        agentId: 'agent-1',
        branchId: 'branch-1',
        status: leadStatus,
        firstName: 'A',
        lastName: 'B',
      },
      agentEmail: 'agent@example.test',
      email: 'agent@example.test',
      verified: true,
    },
  ];
}

const approve = {
  observedVersion: '2026-11-23 09:30:00.123456',
  attemptId: 'att-1',
  decision: 'approve' as const,
};
const leadUpdates = () => hoisted.updates.filter(update => update.table === memberLeads);
const verifiedCash = { leadId: 'lead-1', admission: { kind: 'verified_cash', attemptId: 'att-1' } };

export { approve, contextFor, ctx, hoisted, leadUpdates, row, verifiedCash };
