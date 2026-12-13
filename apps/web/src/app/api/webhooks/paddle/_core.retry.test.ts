import type { IngressCapability } from '@interdomestik/database/ingress';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stand-in for the verified-delivery capability `verifyPaddleWebhook` mints.
const TEST_PADDLE_DELIVERY = Object.freeze({}) as IngressCapability<'paddle-delivery'>;

const hoisted = vi.hoisted(() => ({
  authorizePaddleTenant: vi.fn(),
  resolvePaddleUserOwner: vi.fn(),
  findPaddleSubscriptionByReference: vi.fn(),
  handlePaddleEvent: vi.fn(),
  insertWebhookEvent: vi.fn(),
  isRetryablePaddleWebhookError: vi.fn(() => false),
  markWebhookFailed: vi.fn(),
  markWebhookProcessed: vi.fn(),
  membershipConfirmationDeliveryStore: {},
  parsePaddleWebhookBody: vi.fn(),
  persistInvalidSignatureAttempt: vi.fn(),
  persistInvoiceAndLedgerInvariants: vi.fn(),
  sha256Hex: vi.fn(),
  verifyPaddleWebhook: vi.fn(),
}));

vi.mock('@/actions/thank-you-letter/send', () => ({ sendThankYouLetterCore: vi.fn() }));
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: { api: { requestPasswordReset: vi.fn() } } }));
vi.mock('@/lib/email', () => ({
  paddleDunningEmailDeps: {},
}));
vi.mock('@interdomestik/database', () => ({
  authorizePaddleTenant: hoisted.authorizePaddleTenant,
  resolvePaddleUserOwner: hoisted.resolvePaddleUserOwner,
}));
vi.mock('@interdomestik/domain-membership-billing/subscription', () => ({
  findPaddleSubscriptionByReference: hoisted.findPaddleSubscriptionByReference,
}));
vi.mock('@interdomestik/domain-membership-billing/paddle-webhooks', () => ({
  handlePaddleEvent: hoisted.handlePaddleEvent,
  insertWebhookEvent: hoisted.insertWebhookEvent,
  markWebhookFailed: hoisted.markWebhookFailed,
  markWebhookProcessed: hoisted.markWebhookProcessed,
  parsePaddleWebhookBody: hoisted.parsePaddleWebhookBody,
  persistInvoiceAndLedgerInvariants: hoisted.persistInvoiceAndLedgerInvariants,
  persistInvalidSignatureAttempt: hoisted.persistInvalidSignatureAttempt,
  sha256Hex: hoisted.sha256Hex,
  verifyPaddleWebhook: hoisted.verifyPaddleWebhook,
}));
vi.mock(
  '@interdomestik/domain-membership-billing/paddle-webhooks/membership-confirmation-delivery',
  () => ({
    membershipConfirmationDeliveryStore: hoisted.membershipConfirmationDeliveryStore,
  })
);
vi.mock('@interdomestik/domain-membership-billing/paddle-webhooks/persist', () => ({
  PaddleSubscriptionReferenceAmbiguousError: class PaddleSubscriptionReferenceAmbiguousError extends Error {},
  isPaddleSubscriptionReferenceAmbiguousError: () => false,
  isRetryablePaddleWebhookError: hoisted.isRetryablePaddleWebhookError,
}));
vi.mock('@interdomestik/domain-leads', () => ({
  convertLeadToMember: vi.fn(),
  hasTenantLeadForConversion: vi.fn(),
}));

import { handlePaddleWebhookCore } from './_core';

const RECEIPT_ADMISSION = {
  inserted: true as const,
  webhookEventRowId: 'webhook_event_1',
  receiptLease: { id: 'webhook_event_1', leaseStartedAt: new Date('2026-09-25T08:00:00.000Z') },
};

async function callCore() {
  return handlePaddleWebhookCore({
    paddle: {} as never,
    headers: new Headers(),
    signature: 'paddle-signature',
    secret: 'paddle-secret',
    bodyText: '{"event":"payload"}',
    billingEntity: 'mk',
  });
}

describe('handlePaddleWebhookCore retry contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.sha256Hex.mockReturnValue('payload_hash');
    hoisted.parsePaddleWebhookBody.mockReturnValue({
      parsedPayload: { data: {} },
      eventTypeFromPayload: 'subscription.created',
      eventIdFromPayload: 'evt_retry',
      eventTimestampFromPayload: null,
    });
    hoisted.verifyPaddleWebhook.mockResolvedValue({
      eventData: {
        eventType: 'subscription.created',
        eventId: 'evt_retry',
        data: {
          id: 'sub_retry',
          customerId: 'ctm_01hrffh7gvp29kc7xahm8wddwa',
          customData: { tenantId: 'tenant_mk' },
        },
      },
      signatureValid: true,
      signatureBypassed: false,
      delivery: TEST_PADDLE_DELIVERY,
    });
    hoisted.authorizePaddleTenant.mockImplementation(
      (_delivery: unknown, owner: { tenantId: string }) => mintTestTenantAuthority(owner.tenantId)
    );
    hoisted.findPaddleSubscriptionByReference.mockResolvedValue(null);
    hoisted.resolvePaddleUserOwner.mockResolvedValue(null);
    hoisted.insertWebhookEvent.mockResolvedValue(RECEIPT_ADMISSION);
    hoisted.persistInvoiceAndLedgerInvariants.mockResolvedValue(undefined);
    hoisted.handlePaddleEvent.mockResolvedValue(undefined);
    hoisted.markWebhookProcessed.mockResolvedValue(undefined);
  });

  it('forwards the trusted entity processing scope into domain handling', async () => {
    await expect(callCore()).resolves.toEqual({ status: 200, body: { success: true } });
    expect(hoisted.handlePaddleEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        processingScopeKey: 'entity:mk',
        // The verified delivery reaches the handlers; customData's tenant never becomes an authority.
        delivery: TEST_PADDLE_DELIVERY,
        authority: null,
      }),
      expect.any(Object)
    );
    expect(hoisted.authorizePaddleTenant).not.toHaveBeenCalled();
    // The entity route's verification and its invariant persistence use the same bound delivery.
    expect(hoisted.verifyPaddleWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ billingEntity: 'mk' })
    );
  });

  it('binds delivery persistence to the verified event identity', async () => {
    await expect(callCore()).resolves.toEqual({ status: 200, body: { success: true } });
    expect(hoisted.handlePaddleEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        providerEventId: 'evt_retry',
        webhookPayloadHash: 'payload_hash',
      }),
      expect.objectContaining({
        membershipConfirmationDelivery: hoisted.membershipConfirmationDeliveryStore,
      })
    );
  });

  it.each(['subscription.created', 'subscription.past_due'])(
    'persists typed %s deferrals as retryable failures',
    async eventType => {
      const verified = await hoisted.verifyPaddleWebhook();
      verified.eventData.eventType = eventType;
      hoisted.verifyPaddleWebhook.mockResolvedValue(verified);
      hoisted.handlePaddleEvent.mockRejectedValueOnce(new Error('verified dependency not ready'));
      hoisted.isRetryablePaddleWebhookError.mockReturnValueOnce(true);

      await expect(callCore()).rejects.toThrow('verified dependency not ready');
      expect(hoisted.markWebhookFailed).toHaveBeenCalledWith(
        expect.objectContaining({
          receiptLease: RECEIPT_ADMISSION.receiptLease,
          retryable: true,
        }),
        expect.any(Object)
      );
      expect(hoisted.markWebhookProcessed).not.toHaveBeenCalled();
    }
  );

  it('keeps unexpected processing failures permanent', async () => {
    hoisted.handlePaddleEvent.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(callCore()).rejects.toThrow('database unavailable');
    expect(hoisted.markWebhookFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptLease: RECEIPT_ADMISSION.receiptLease,
        retryable: false,
      }),
      expect.any(Object)
    );
    expect(hoisted.markWebhookProcessed).not.toHaveBeenCalled();
  });

  it('records a pilot writer refusal before acknowledging the delivery', async () => {
    const failure = new Error('Checkout reconciliation failed', {
      cause: Object.assign(new Error('Role store closed'), { code: 'PK101' }),
    });
    hoisted.handlePaddleEvent.mockRejectedValue(failure);
    hoisted.markWebhookFailed.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await expect(callCore()).rejects.toBe(failure);
    await expect(callCore()).resolves.toEqual({
      status: 200,
      body: { success: false, error: 'PILOT_ROLE_WRITER_CLOSED' },
    });
    expect(hoisted.markWebhookFailed).toHaveBeenLastCalledWith(
      expect.objectContaining({
        error: new Error('PILOT_ROLE_WRITER_CLOSED'),
        receiptLease: RECEIPT_ADMISSION.receiptLease,
        retryable: false,
      }),
      expect.any(Object)
    );
    expect(hoisted.markWebhookProcessed).not.toHaveBeenCalled();
    hoisted.insertWebhookEvent.mockResolvedValueOnce({ inserted: false });
    await expect(callCore()).resolves.toMatchObject({ body: { duplicate: true } });
    expect(hoisted.handlePaddleEvent).toHaveBeenCalledTimes(2);
  });

  it('preserves invalid-signature persistence before processing', async () => {
    hoisted.verifyPaddleWebhook.mockRejectedValueOnce(new Error('Invalid signature'));

    await expect(callCore()).resolves.toEqual({
      status: 401,
      body: { error: 'Invalid signature' },
    });
    expect(hoisted.persistInvalidSignatureAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'subscription.created',
        eventId: 'evt_retry',
        processingScopeKey: 'entity:mk',
      }),
      expect.any(Object)
    );
    // Unverified evidence never carries a tenant.
    expect(hoisted.persistInvalidSignatureAttempt.mock.calls[0]?.[0]).not.toHaveProperty(
      'tenantId'
    );
    expect(hoisted.insertWebhookEvent).not.toHaveBeenCalled();
  });
});
