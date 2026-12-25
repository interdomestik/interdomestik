import { authority, memberSession, mocks, operationId } from './create.test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemberSupportHandoffCore } from './create';

const input = {
  contactPreference: 'phone' as const,
  message: 'Is the sensor missing in the offer?',
  operationId,
  subject: 'Offer',
};
const row = {
  claimId: null,
  contactPreference: 'phone',
  message: input.message,
  subject: input.subject,
};
const send = (overrides: Record<string, unknown> = {}) =>
  createMemberSupportHandoffCore(
    { authority, input: { ...input, ...overrides }, session: memberSession() },
    { logAuditEvent: mocks.logAuditEvent }
  );
const receipt = { success: true, data: { id: `support_handoff_${operationId}` } };

// The same rules on a real database: message-integration/support-handoff-receipt.test-support.ts.
describe('one message for one draft', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.select.mockReturnValue(mocks.selectChain);
    mocks.selectChain.from.mockReturnValue(mocks.storedChain);
    mocks.stored.mockResolvedValue([]);
    mocks.returning.mockResolvedValue([{ id: 'stored' }]);
  });

  it.each([undefined, '', 'support_handoff_1', `${operationId} `, operationId.toUpperCase()])(
    'refuses the operation id %o before any data access',
    async wrong => {
      await expect(send({ operationId: wrong })).resolves.toMatchObject({ success: false });
      expect(mocks.withTenantContext).not.toHaveBeenCalled();
    }
  );

  it('answers a repeat with the stored id, without a second row or audit record', async () => {
    await expect(send()).resolves.toEqual(receipt);
    expect(mocks.logAuditEvent).toHaveBeenCalledOnce();

    mocks.stored.mockResolvedValue([row]);
    await expect(send({ subject: '  Offer ' })).resolves.toEqual(receipt);
    expect(mocks.insertValues).toHaveBeenCalledOnce();
    expect(mocks.logAuditEvent).toHaveBeenCalledOnce();
  });

  it('answers with the stored id when the first sending lands between look and write', async () => {
    mocks.stored.mockResolvedValueOnce([]).mockResolvedValueOnce([row]);
    mocks.returning.mockResolvedValue([]);
    await expect(send()).resolves.toEqual(receipt);
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['text', { message: 'A quite different message' }],
    ['subject', { subject: 'Something else' }],
    ['case', { claimId: 'claim-1' }],
    ['way of contact', { contactPreference: 'email' }],
  ])('refuses the same id with another %s', async (_name, change) => {
    mocks.stored.mockResolvedValue([row]);
    await expect(send(change)).resolves.toMatchObject({ success: false, code: 'CONFLICT' });
    expect(mocks.insertValues).not.toHaveBeenCalled();
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it('refuses an id that somebody else has used, without saying more', async () => {
    mocks.returning.mockResolvedValue([]);
    await expect(send()).resolves.toMatchObject({ success: false, code: 'CONFLICT' });
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });
});
