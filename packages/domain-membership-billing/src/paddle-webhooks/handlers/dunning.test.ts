import { hoisted } from './dunning.test-support';
import { renderPaymentFailedEmail } from '@interdomestik/domain-communications/email-templates';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RetryablePaddleWebhookError } from '../errors';
import { handleSubscriptionPastDue } from './dunning';
import {
  TEST_PADDLE_DELIVERY,
  createPastDueSubscriptionEvent,
  mockRacedSubscriptionInsert,
  mockSubscriptionOwner,
  mockUserOwner,
} from './test-support';

describe('handleSubscriptionPastDue', () => {
  const returning = vi.fn();
  const where = vi.fn();
  const set = vi.fn();
  const columns = { id: 'id_col', tenantId: 'tenant_col', userId: 'user_col' };
  Object.assign(hoisted.subscriptions, columns);

  beforeEach(() => {
    returning.mockReset().mockResolvedValue([{ id: 'sub_existing' }]);
    where.mockReset().mockReturnValue({ returning });
    set.mockReset().mockReturnValue({ where });
    hoisted.db.update.mockReturnValue({ set });
  });

  it('takes over the sponsored anchor in the same unordered past-due update', async () => {
    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_anchor', tenantId: 'tenant_abc' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_anchor',
      tenantId: 'tenant_abc',
      userId: 'user_123',
      provider: 'group_sponsor',
      dunningAttemptCount: 1,
    });
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      tenantId: 'tenant_abc',
      email: 'member@example.com',
      name: 'Member',
    });
    await handleSubscriptionPastDue(createPastDueSubscriptionEvent());
    expect(set).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        provider: 'paddle',
        status: 'past_due',
        providerSubscriptionId: 'sub_paddle_456',
        dunningAttemptCount: 2,
      })
    );
    expect(hoisted.db.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['lost row', null],
    ['changed owner', { id_col: 'sub_existing', tenant_col: 'tenant_abc', user_col: 'other' }],
    ['changed tenant', { id_col: 'sub_existing', tenant_col: 'other', user_col: 'user_123' }],
  ] as const)('refuses a %s before audit and email', async (_race, liveRow) => {
    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_abc' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_existing',
      tenantId: 'tenant_abc',
      userId: 'user_123',
      dunningAttemptCount: 0,
    });
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      tenantId: 'tenant_abc',
      email: 'member@example.com',
      name: 'Member',
    });
    where.mockImplementation(({ conditions }) => ({
      returning: () =>
        Promise.resolve(
          liveRow &&
            conditions.every(
              ({ left, right }: { left: keyof NonNullable<typeof liveRow>; right: string }) =>
                liveRow[left] === right
            )
            ? [{ id: liveRow.id_col }]
            : []
        ),
    }));
    const deps = { logAuditEvent: vi.fn(), sendPaymentFailedEmail: vi.fn() };
    await expect(handleSubscriptionPastDue(createPastDueSubscriptionEvent(), deps)).rejects.toThrow(
      RetryablePaddleWebhookError
    );
    expect(where).toHaveBeenCalledOnce();
    expect(set.mock.calls[0][0]).not.toHaveProperty('userId');
    expect(set.mock.calls[0][0]).not.toHaveProperty('tenantId');
    expect(deps.logAuditEvent).not.toHaveBeenCalled();
    expect(deps.sendPaymentFailedEmail).not.toHaveBeenCalled();
  });

  it('requires the owner predicate after an insert race', async () => {
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      tenantId: 'tenant_abc',
      email: 'member@example.com',
      name: 'Member',
    });
    hoisted.db.query.subscriptions.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ id: 'sub_raced', tenantId: 'tenant_abc', userId: 'user_123' });
    const { mockWhere } = mockRacedSubscriptionInsert(hoisted);
    mockWhere.mockReturnValue({ returning: () => Promise.resolve([]) });
    const deps = { logAuditEvent: vi.fn(), sendPaymentFailedEmail: vi.fn() };
    await expect(handleSubscriptionPastDue(createPastDueSubscriptionEvent(), deps)).rejects.toThrow(
      RetryablePaddleWebhookError
    );
    expect(mockWhere).toHaveBeenCalledWith({
      op: 'and',
      conditions: [
        { op: 'eq', left: columns.id, right: 'sub_raced' },
        { op: 'eq', left: columns.tenantId, right: 'tenant_abc' },
        { op: 'eq', left: columns.userId, right: 'user_123' },
      ],
    });
    expect(deps.logAuditEvent).not.toHaveBeenCalled();
    expect(deps.sendPaymentFailedEmail).not.toHaveBeenCalled();
  });

  it.each([
    { success: true, id: 'mail-1' },
    { success: false, suppressed: true, error: 'email_suppressed' },
    undefined,
  ])('only logs a confirmed first dunning delivery as sent (%j)', async delivery => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const sendPaymentFailedEmail = vi.fn().mockResolvedValue(delivery);

    hoisted.db.query.subscriptions.findFirst.mockResolvedValueOnce(null);
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      email: 'test@example.com',
      name: 'Member',
      tenantId: 'tenant_abc',
    });

    await handleSubscriptionPastDue(createPastDueSubscriptionEvent(), { sendPaymentFailedEmail });
    const sent = log.mock.calls.some(([message]) =>
      String(message).includes('Day 0 dunning email sent')
    );
    log.mockRestore();
    expect(sent).toBe(delivery?.success === true);

    expect(sendPaymentFailedEmail).toHaveBeenCalledWith(
      'test@example.com',
      expect.objectContaining({
        locale: 'sq',
        memberName: 'Member',
        planName: 'Asistenca',
        gracePeriodDays: 14,
      })
    );
  });

  it('writes the past-due mail of a member of the Macedonian tenant in Macedonian', async () => {
    const sendPaymentFailedEmail = vi.fn();
    hoisted.db.query.subscriptions.findFirst.mockResolvedValueOnce(null);
    mockUserOwner(hoisted, 'tenant_mk');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      email: 'test@example.com',
      name: 'Member',
      tenantId: 'tenant_mk',
    });
    await handleSubscriptionPastDue(createPastDueSubscriptionEvent(), { sendPaymentFailedEmail });
    const mail = renderPaymentFailedEmail(sendPaymentFailedEmail.mock.calls[0]?.[1]);
    expect(mail.subject).toContain('Плаќањето не успеа');
  });

  it('does not resend the payment failed email after the first dunning attempt', async () => {
    const sendPaymentFailedEmail = vi.fn().mockResolvedValue(undefined);

    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_abc' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValueOnce({
      id: 'sub_existing',
      tenantId: 'tenant_abc',
      userId: 'user_123',
      dunningAttemptCount: 1,
    });
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      email: 'test@example.com',
      name: 'Member',
      tenantId: 'tenant_abc',
    });

    await handleSubscriptionPastDue(createPastDueSubscriptionEvent(), { sendPaymentFailedEmail });

    expect(sendPaymentFailedEmail).not.toHaveBeenCalled();
  });

  it('uses existing subscription user when past-due customData omits userId', async () => {
    const sendPaymentFailedEmail = vi.fn().mockResolvedValue(undefined);

    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_abc' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_existing',
      tenantId: 'tenant_abc',
      userId: 'user_canonical',
      dunningAttemptCount: 0,
    });
    mockUserOwner(hoisted, 'tenant_abc');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_canonical',
      email: 'canonical@example.com',
      name: 'Canonical',
      tenantId: 'tenant_abc',
    });

    await handleSubscriptionPastDue(
      {
        delivery: TEST_PADDLE_DELIVERY,
        data: {
          id: 'sub_paddle_456',
          status: 'past_due',
          customData: { tenantId: 'tenant_abc' },
          items: [
            {
              price: { id: 'pri_123', unitPrice: { amount: '1000', currencyCode: 'USD' } },
            },
          ],
          currentBillingPeriod: { startsAt: '2023-01-01', endsAt: '2024-01-01' },
        },
      },
      { sendPaymentFailedEmail }
    );

    expect(sendPaymentFailedEmail).toHaveBeenCalledWith(
      'canonical@example.com',
      expect.objectContaining({ memberName: 'Canonical' })
    );
  });

  it('skips dunning writes when provider tenant metadata conflicts with canonical tenant', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sendPaymentFailedEmail = vi.fn().mockResolvedValue(undefined);

    mockSubscriptionOwner(hoisted, { subscriptionId: 'sub_existing', tenantId: 'tenant_real' });
    hoisted.db.query.subscriptions.findFirst.mockResolvedValue({
      id: 'sub_existing',
      tenantId: 'tenant_real',
      userId: 'user_123',
      dunningAttemptCount: 0,
    });
    mockUserOwner(hoisted, 'tenant_real');
    hoisted.db.query.user.findFirst.mockResolvedValue({
      id: 'user_123',
      email: 'test@example.com',
      name: 'Member',
      tenantId: 'tenant_real',
    });

    await handleSubscriptionPastDue(
      {
        delivery: TEST_PADDLE_DELIVERY,
        data: {
          id: 'sub_paddle_456',
          status: 'past_due',
          customData: { userId: 'user_123', tenantId: 'tenant_bad' },
          items: [
            {
              price: { id: 'pri_123', unitPrice: { amount: '1000', currencyCode: 'USD' } },
            },
          ],
          currentBillingPeriod: { startsAt: '2023-01-01', endsAt: '2024-01-01' },
        },
      },
      { sendPaymentFailedEmail }
    );

    expect(hoisted.db.insert).not.toHaveBeenCalled();
    expect(hoisted.db.update).not.toHaveBeenCalled();
    expect(sendPaymentFailedEmail).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('customData tenant=tenant_bad'));

    warnSpy.mockRestore();
  });
});
