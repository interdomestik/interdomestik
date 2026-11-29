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
import { DrizzleQueryError } from 'drizzle-orm';
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const sameEndpointOwner = { tenantId: 'tenant_mk', userId: 'user-123' };
const endpointConflict = { error: 'Push subscription endpoint already registered' };
const uniqueViolation = Object.assign(new Error('duplicate key'), { code: '23505' });
const otherViolation = Object.assign(new Error('foreign key violation'), { code: '23503' });
const queryError = (cause: Error) =>
  new DrizzleQueryError('insert fixture', ['fixture-key'], cause);
const wrappedUniqueViolation = queryError(uniqueViolation);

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
  expect(mockUpdateChain.set).toHaveBeenCalledWith({
    p256dh: 'p256',
    auth: 'auth',
    userAgent: 'UA',
    updatedAt: expect.any(Date),
  });
  expect(mockUpdateChain.where).toHaveBeenCalledWith({
    type: 'and',
    conditions: [
      { type: 'eq', field: 'endpoint', value: validPushBody.endpoint },
      { type: 'eq', field: 'tenant_id', value: sameEndpointOwner.tenantId },
      { type: 'eq', field: 'user_id', value: sameEndpointOwner.userId },
    ],
  });
}

function mockExistingSubscription(owner = sameEndpointOwner) {
  mockSelectChain.limit.mockResolvedValue([subscriptionFor(owner)]);
}

function mockRacedInsertSubscription(error: unknown, owner = sameEndpointOwner) {
  mockSelectChain.limit.mockResolvedValueOnce([]).mockResolvedValueOnce([subscriptionFor(owner)]);
  mockInsertChain.values.mockRejectedValueOnce(error);
}

const returningUpdate = vi.fn();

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
    mockUpdateChain.where.mockReturnValue({ returning: returningUpdate });
    returningUpdate.mockResolvedValue([{ id: 'sub-1' }]);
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

  it('refuses a lost update before auditing', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockExistingSubscription();
    returningUpdate.mockResolvedValueOnce([]);

    await expectJsonResponse(await POST(postRequest()), 409, endpointConflict);
    expectValidPushUpdate();
    expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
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

  it.each([
    ['another user in the same tenant', { tenantId: 'tenant_mk', userId: 'other-user' }],
    ['the same user in another tenant', { tenantId: 'tenant_other', userId: 'user-123' }],
  ])('returns 409 when a raced insert finds %s', async (_caseName, owner) => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockRacedInsertSubscription(wrappedUniqueViolation, owner);

    const response = await POST(postRequest());

    await expectJsonResponse(response, 409, endpointConflict);
    expect(mockInsertChain.values).toHaveBeenCalledTimes(1);
    expect(mockSelectChain.limit).toHaveBeenCalledTimes(2);
    expect(mockUpdateChain.set).not.toHaveBeenCalled();
    expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['bare unique violation', uniqueViolation],
    ['Drizzle unique violation', wrappedUniqueViolation],
  ])('updates the same endpoint owner after a %s', async (_caseName, error) => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockRacedInsertSubscription(error);

    const response = await POST(postRequest());
    await expectJsonResponse(response, 200, { success: true });
    expect(mockInsertChain.values).toHaveBeenCalledTimes(1);
    expectValidPushUpdate();
  });

  it('returns 409 when the raced endpoint is invisible on reread', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockInsertChain.values.mockRejectedValueOnce(wrappedUniqueViolation);

    await expectJsonResponse(await POST(postRequest()), 409, endpointConflict);
    expect(mockSelectChain.limit).toHaveBeenCalledTimes(2);
    expect(mockUpdateChain.set).not.toHaveBeenCalled();
    expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it.each([0, 2])('returns 409 when the guarded retry updates %i rows', async count => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockRacedInsertSubscription(wrappedUniqueViolation);
    returningUpdate.mockResolvedValueOnce(Array.from({ length: count }, () => ({ id: 'sub-1' })));

    await expectJsonResponse(await POST(postRequest()), 409, endpointConflict);
    expectValidPushUpdate();
    expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['unrelated bare code', otherViolation],
    ['unrelated Drizzle cause', queryError(otherViolation)],
    ['arbitrary wrapper', new Error('wrapper', { cause: uniqueViolation })],
    ['deeper Drizzle cause', queryError(wrappedUniqueViolation)],
    ['Drizzle error with no cause', new DrizzleQueryError('insert fixture', [])],
    ['null rejection', null],
  ])('leaves a %s on the unexpected-error path', async (_caseName, error) => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
      mockInsertChain.values.mockRejectedValueOnce(error);

      await expectJsonResponse(await POST(postRequest()), 500, {
        error: 'Failed to save push subscription',
      });
      expect(mockSelectChain.limit).toHaveBeenCalledTimes(1);
      expect(mockUpdateChain.set).not.toHaveBeenCalled();
      expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
    } finally {
      logError.mockRestore();
    }
  });
});
