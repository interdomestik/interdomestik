import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleSubscriptionChanged } from './subscriptions';
import {
  TEST_PADDLE_DELIVERY,
  mockSubscriptionOwner,
  mockUserOwner,
  resetPaddleHandlerMocks,
} from './test-support';

const hoisted = await vi.hoisted(async () => {
  const { createHoistedPaddleHandlerMocks } = await import('./test-support');
  const mocks = createHoistedPaddleHandlerMocks();
  return {
    ...mocks,
    subscriptions: {
      ...mocks.subscriptions,
      tenantId: 'subscriptions.tenant_id',
      userId: 'subscriptions.user_id',
    },
  };
});

vi.mock('@interdomestik/database', async () =>
  (await import('./test-support')).createPaddleDatabaseMockModule(hoisted)
);
vi.mock('../../commissions/create', async () =>
  (await import('./test-support')).createCommissionMockModule()
);

vi.mock('@interdomestik/database/member-number', async () =>
  (await import('./test-support')).createMemberNumberMockModule()
);

describe('subscription confirmation dispatch', () => {
  const logAuditEvent = vi.fn();
  const sendThankYouLetter = vi.fn();
  beforeEach(() => {
    resetPaddleHandlerMocks(hoisted);
    sendThankYouLetter.mockResolvedValue({ success: true, id: 'email_123' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue(undefined);
    mockUserOwner(hoisted, 'tenant_mk');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      email: 'member@example.test',
      name: 'Member One',
      memberNumber: 'MEM-2026-001',
      tenantId: 'tenant_mk',
    });
  });

  it('fails closed before dispatch when provider tenant conflicts with an existing subscription', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_real' });
    mockUserOwner(hoisted, 'tenant_real');
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_existing',
      tenantId: 'tenant_real',
      userId: 'user_123',
    });
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      email: 'member@example.test',
      tenantId: 'tenant_real',
    });

    await expect(
      handleSubscriptionChanged(
        {
          delivery: TEST_PADDLE_DELIVERY,
          eventType: 'subscription.updated',
          data: {
            id: 'sub_existing',
            status: 'active',
            customData: { userId: 'user_123', tenantId: 'tenant_bad' },
            items: [
              {
                price: { id: 'pri_123', unitPrice: { amount: '1000', currencyCode: 'USD' } },
              },
            ],
            currentBillingPeriod: { startsAt: '2023-01-01', endsAt: '2024-01-01' },
          },
        },
        { logAuditEvent, sendThankYouLetter }
      )
    ).rejects.toThrow('customData tenant=tenant_bad conflicts with canonical tenant=tenant_real');

    expect(hoisted.tx.insert).not.toHaveBeenCalled();
    expect(hoisted.tx.update).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(sendThankYouLetter).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('rejects an invalid provider payload as retryable before any write or dispatch', async () => {
    await expect(
      handleSubscriptionChanged(
        {
          delivery: TEST_PADDLE_DELIVERY,
          eventType: 'subscription.updated',
          data: { id: 'sub_123', customData: { userId: 'user_123' } },
        },
        { logAuditEvent, sendThankYouLetter }
      )
    ).rejects.toThrow('Invalid Paddle subscription data: status (invalid_type)');

    expect(hoisted.tx.insert).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(sendThankYouLetter).not.toHaveBeenCalled();
  });

  it('fails before dispatch when a valid event has no canonical tenant context', async () => {
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue(undefined);
    hoisted.resolution.resolvePaddleUserOwner.mockResolvedValue(null);
    hoisted.db.query.user.findFirst.mockResolvedValue(undefined);

    await expect(
      handleSubscriptionChanged(
        {
          delivery: TEST_PADDLE_DELIVERY,
          eventType: 'subscription.created',
          data: {
            id: 'sub_missing_tenant',
            status: 'active',
            customData: { userId: 'user_without_tenant' },
            items: [
              {
                price: { id: 'pri_123', unitPrice: { amount: '2000', currencyCode: 'EUR' } },
              },
            ],
            currentBillingPeriod: { startsAt: '2026-01-01', endsAt: '2027-01-01' },
          },
        },
        { logAuditEvent, sendThankYouLetter }
      )
    ).rejects.toThrow('Unable to resolve subscription context');

    expect(hoisted.tx.insert).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(sendThankYouLetter).not.toHaveBeenCalled();
  });

  it('uses the existing subscription user when provider custom data omits userId', async () => {
    const returning = vi.fn().mockResolvedValue([{ id: 'sub_existing' }]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    hoisted.tx.update.mockReturnValue({ set });
    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_abc' });
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_existing',
      tenantId: 'tenant_abc',
      userId: 'user_canonical',
    });
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_canonical',
      email: 'member@example.test',
      tenantId: 'tenant_abc',
    });

    await handleSubscriptionChanged(
      {
        delivery: TEST_PADDLE_DELIVERY,
        eventType: 'subscription.updated',
        data: {
          id: 'sub_paddle_456',
          status: 'active',
          customData: { tenantId: 'tenant_abc' },
          items: [
            {
              price: { id: 'pri_123', unitPrice: { amount: '1000', currencyCode: 'USD' } },
            },
          ],
          currentBillingPeriod: { startsAt: '2023-01-01', endsAt: '2024-01-01' },
        },
      },
      { logAuditEvent, sendThankYouLetter }
    );

    expect(set).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ provider: 'paddle', providerSubscriptionId: 'sub_paddle_456' })
    );
    expect(set.mock.calls[0][0]).not.toHaveProperty('tenantId');
    expect(set.mock.calls[0][0]).not.toHaveProperty('userId');
    expect(where).toHaveBeenCalledExactlyOnceWith({
      op: 'and',
      conditions: [
        { op: 'eq', left: hoisted.subscriptions.id, right: 'sub_existing' },
        { op: 'eq', left: hoisted.subscriptions.tenantId, right: 'tenant_abc' },
        { op: 'eq', left: hoisted.subscriptions.userId, right: 'user_canonical' },
      ],
    });
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        entityId: 'sub_paddle_456',
        metadata: expect.objectContaining({ userId: 'user_canonical' }),
      })
    );
  });

  it('rejects a zero-row update before recording events, auditing or sending confirmation', async () => {
    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_mk' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_existing',
      tenantId: 'tenant_mk',
      userId: 'user_123',
    });
    const returning = vi.fn().mockResolvedValue([]);
    hoisted.updatedUserValues.mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) });
    const prepareThankYouLetter = vi.fn(({ email }) => ({
      to: email,
      subject: 'Membership confirmed',
      html: '<p>Membership confirmed</p>',
      text: 'Membership confirmed',
    }));
    const membershipConfirmationDelivery = {
      claimExisting: vi.fn().mockResolvedValue({ kind: 'not_found' }),
      claim: vi.fn(({ snapshot }) =>
        Promise.resolve({
          kind: 'claimed' as const,
          deliveryId: 'delivery_123',
          requiresEffects: true,
          snapshot,
        })
      ),
      ready: vi.fn(),
      complete: vi.fn(),
      skip: vi.fn(),
      fail: vi.fn(),
    };
    await expect(
      handleSubscriptionChanged(
        {
          delivery: TEST_PADDLE_DELIVERY,
          eventType: 'subscription.created',
          providerEventId: 'evt_provider_1',
          webhookPayloadHash: 'payload_hash_1',
          data: {
            id: 'sub_paddle_456',
            status: 'active',
            customData: { userId: 'user_123', tenantId: 'tenant_mk', locale: 'en' },
            items: [
              {
                price: {
                  id: 'pri_123',
                  name: 'Annual membership',
                  unitPrice: { amount: '2000', currencyCode: 'EUR' },
                },
              },
            ],
            billingCycle: { frequency: 1, interval: 'year' },
            currentBillingPeriod: { startsAt: '2026-01-01', endsAt: '2027-01-01' },
          },
        },
        { logAuditEvent, membershipConfirmationDelivery, prepareThankYouLetter, sendThankYouLetter }
      )
    ).rejects.toMatchObject({
      name: 'RetryablePaddleWebhookError',
      message: 'Paddle subscription sub_paddle_456 update requires one row for the resolved owner',
    });

    expect(membershipConfirmationDelivery.claim).toHaveBeenCalledOnce();
    expect(returning).toHaveBeenCalledExactlyOnceWith({ id: hoisted.subscriptions.id });
    expect(hoisted.appendEvent).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(membershipConfirmationDelivery.ready).not.toHaveBeenCalled();
    expect(sendThankYouLetter).not.toHaveBeenCalled();
  });
});
