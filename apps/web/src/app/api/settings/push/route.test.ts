import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { sameOriginWriteHeaders, testWriteRefusals } from '@/test/session-write.test-support';
import {
  hoistedMocks,
  mockSelectChain,
  mockInsertChain,
  mockUpdateChain,
  mockWithTenantContext,
  validPushBody,
} from './route.test-support';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const sameEndpointOwner = { tenantId: 'tenant_mk', userId: 'user-123' };
const endpointConflict = { error: 'Push subscription endpoint already registered' };
const uniqueViolation = Object.assign(new Error('duplicate key'), { code: '23505' });

function authenticatedSession(tenantId: string | null = 'tenant_mk') {
  return { user: { id: 'user-123', role: 'member', tenantId } };
}

function postRequest(body: unknown = validPushBody): Request {
  return new Request('http://localhost:3000/api/settings/push', {
    method: 'POST',
    headers: sameOriginWriteHeaders('application/json'),
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function subscriptionFor(owner = sameEndpointOwner) {
  return {
    id: 'sub-1',
    endpoint: validPushBody.endpoint,
    ...owner,
  };
}

async function expectJsonResponse(
  response: Response,
  status: number,
  body: Record<string, unknown>
) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual(body);
}

function expectNoPushWriteOrAudit() {
  expect(mockInsertChain.values).not.toHaveBeenCalled();
  expect(mockUpdateChain.set).not.toHaveBeenCalled();
  expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
}

function expectValidPushUpdate() {
  expect(mockUpdateChain.set).toHaveBeenCalledWith(
    expect.objectContaining({
      ...sameEndpointOwner,
      endpoint: validPushBody.endpoint,
      p256dh: 'p256',
      auth: 'auth',
      userAgent: 'UA',
      updatedAt: expect.any(Date),
    })
  );
}

function mockExistingSubscription(owner = sameEndpointOwner) {
  mockSelectChain.limit.mockResolvedValue([subscriptionFor(owner)]);
}

function mockRacedInsertSubscription(owner = sameEndpointOwner) {
  mockSelectChain.limit.mockResolvedValueOnce([]).mockResolvedValueOnce([subscriptionFor(owner)]);
  mockInsertChain.values.mockRejectedValueOnce(uniqueViolation);
}

describe('POST /api/settings/push', () => {
  testWriteRefusals({
    route: '/api/settings/push',
    handle: POST,
    effects: [hoistedMocks.getSession, hoistedMocks.enforceRateLimit, mockWithTenantContext],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectChain.from.mockReturnThis();
    mockSelectChain.where.mockReturnThis();
    mockSelectChain.limit.mockResolvedValue([]);
    mockInsertChain.values.mockResolvedValue(undefined);
    mockUpdateChain.set.mockReturnThis();
    mockUpdateChain.where.mockResolvedValue(undefined);
  });

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    const response = await POST(postRequest());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
    expect(mockWithTenantContext).not.toHaveBeenCalled();
  });

  it('returns 401 if user is not authenticated', async () => {
    hoistedMocks.getSession.mockResolvedValue(null);

    const response = await POST(postRequest());
    await expectJsonResponse(response, 401, { error: 'UNAUTHORIZED' });
  });

  it('returns 401 when tenant identity is missing', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession(null));

    const response = await POST(postRequest());

    await expectJsonResponse(response, 401, { error: 'UNAUTHORIZED' });
    expect(mockSelectChain.from).not.toHaveBeenCalled();
    expectNoPushWriteOrAudit();
  });

  it('returns 400 on invalid JSON', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());

    const response = await POST(postRequest('invalid json'));
    await expectJsonResponse(response, 400, { error: 'Invalid JSON' });
  });

  it('returns 400 on missing fields', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());

    const response = await POST(postRequest({ endpoint: '' }));
    await expectJsonResponse(response, 400, { error: 'Invalid subscription data' });
  });

  it('reports only safe diagnostics when saving fails', async () => {
    const label = 'Error saving push subscription:';
    const rawDetail = 'synthetic push insert detail';
    const error = Object.assign(new Error(rawDetail, { cause: new Error(rawDetail) }), {
      name: 'SyntheticStorageError',
      code: 'SYNTHETIC_FAILURE',
      detail: rawDetail,
    });
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockInsertChain.values.mockRejectedValueOnce(error);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await POST(postRequest());

      await expectJsonResponse(response, 500, { error: 'Failed to save push subscription' });
      expect(errorLog.mock.calls).toEqual([[label, expect.any(Error)]]);
      expect(inspect(errorLog.mock.calls, { depth: null })).not.toContain(rawDetail);
      const [[, loggedError]] = errorLog.mock.calls;
      expect(loggedError).not.toBe(error);
      expect(loggedError.message).toBe(label);
      expect(loggedError.cause).toStrictEqual({
        name: 'SyntheticStorageError',
        code: 'SYNTHETIC_FAILURE',
      });
    } finally {
      errorLog.mockRestore();
    }
  });

  it('creates a new subscription when none exists', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockSelectChain.limit.mockResolvedValue([]);

    const response = await POST(postRequest());

    await expectJsonResponse(response, 200, { success: true });
    expect(readTenantAuthority(mockWithTenantContext.mock.calls[0][0]).tenantId).toBe('tenant_mk');
    expect(mockInsertChain.values).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'test-id-123',
        ...sameEndpointOwner,
        endpoint: validPushBody.endpoint,
        p256dh: 'p256',
        auth: 'auth',
        userAgent: 'UA',
      })
    );
  });

  it('updates subscription when it exists', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockExistingSubscription();

    const response = await POST(postRequest());
    await expectJsonResponse(response, 200, { success: true });
    expectValidPushUpdate();
  });

  it.each([
    ['another user in the same tenant', { tenantId: 'tenant_mk', userId: 'other-user' }],
    ['the same user in another tenant', { tenantId: 'tenant_other', userId: 'user-123' }],
  ])('returns 409 when the endpoint belongs to %s', async (_caseName, owner) => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockExistingSubscription(owner);

    const response = await POST(postRequest());

    await expectJsonResponse(response, 409, endpointConflict);
    expectNoPushWriteOrAudit();
  });

  it('returns 409 when a raced insert finds another endpoint owner', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockRacedInsertSubscription({ tenantId: 'tenant_other', userId: 'other-user' });

    const response = await POST(postRequest());

    await expectJsonResponse(response, 409, endpointConflict);
    expect(mockInsertChain.values).toHaveBeenCalledTimes(1);
    expect(mockSelectChain.limit).toHaveBeenCalledTimes(2);
    expect(mockUpdateChain.set).not.toHaveBeenCalled();
    expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it('updates when a raced insert finds the same endpoint owner', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockRacedInsertSubscription();

    const response = await POST(postRequest());
    await expectJsonResponse(response, 200, { success: true });
    expect(mockInsertChain.values).toHaveBeenCalledTimes(1);
    expectValidPushUpdate();
  });
});
