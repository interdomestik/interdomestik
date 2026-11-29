import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { sameOriginWriteHeaders, testWriteRefusals } from '@/test/session-write.test-support';
import {
  hoistedMocks,
  mockDeleteChain,
  mockWithTenantContext,
  validPushBody,
} from './route.test-support';
import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE } from './route';

const validDeleteBody = { endpoint: validPushBody.endpoint };
const sameEndpointOwner = { tenantId: 'tenant_mk', userId: 'user-123' };
function authenticatedSession(tenantId: string | null = 'tenant_mk') {
  return { user: { id: 'user-123', role: 'member', tenantId } };
}

function deleteRequest(body: unknown = validDeleteBody): Request {
  return new Request('http://localhost:3000/api/settings/push', {
    method: 'DELETE',
    headers: sameOriginWriteHeaders('application/json'),
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function expectJsonResponse(
  response: Response,
  status: number,
  body: Record<string, unknown>
) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual(body);
}

describe('DELETE /api/settings/push', () => {
  testWriteRefusals({
    route: '/api/settings/push',
    method: 'DELETE',
    handle: DELETE,
    effects: [hoistedMocks.getSession, hoistedMocks.enforceRateLimit, mockWithTenantContext],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteChain.where.mockResolvedValue(undefined);
  });

  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    const response = await DELETE(deleteRequest());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
    expect(mockWithTenantContext).not.toHaveBeenCalled();
  });

  it('returns 401 if user is not authenticated', async () => {
    hoistedMocks.getSession.mockResolvedValue(null);

    const response = await DELETE(deleteRequest());
    await expectJsonResponse(response, 401, { error: 'UNAUTHORIZED' });
  });

  it('returns 401 when tenant identity is missing', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession(null));

    const response = await DELETE(deleteRequest());

    await expectJsonResponse(response, 401, { error: 'UNAUTHORIZED' });
    expect(mockDeleteChain.where).not.toHaveBeenCalled();
    expect(hoistedMocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it('returns 400 on invalid JSON', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());

    const response = await DELETE(deleteRequest('invalid json'));
    await expectJsonResponse(response, 400, { error: 'Invalid JSON' });
  });

  it('returns 400 when endpoint is missing', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());

    const response = await DELETE(deleteRequest({}));
    await expectJsonResponse(response, 400, { error: 'Invalid subscription' });
  });

  it('reports a nested provider code without exposing raw details', async ({ onTestFinished }) => {
    const rawDetail = 'synthetic push delete detail';
    const providerCause = Object.assign(new Error(rawDetail), {
      code: 'SYNTHETIC_FAILURE',
      detail: rawDetail,
    });
    const error = new Error(rawDetail, { cause: providerCause });
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());
    mockDeleteChain.where.mockRejectedValueOnce(error);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => {
      errorLog.mockRestore();
    });

    const response = await DELETE(deleteRequest());

    await expectJsonResponse(response, 500, { error: 'Failed to delete push subscription' });
    expect(errorLog).toHaveBeenCalledTimes(1);
    const [[label, loggedError]] = errorLog.mock.calls;
    expect(label).toBe('Error deleting push subscription:');
    expect(loggedError).toBeInstanceOf(Error);
    expect(loggedError).not.toBe(error);
    expect(loggedError).toMatchObject({ message: label });
    expect(loggedError.cause).toStrictEqual({ name: 'Error', code: 'SYNTHETIC_FAILURE' });
    expect(inspect(errorLog.mock.calls, { depth: null })).not.toContain(rawDetail);
  });

  it('deletes subscription by endpoint', async () => {
    hoistedMocks.getSession.mockResolvedValue(authenticatedSession());

    const response = await DELETE(deleteRequest());

    await expectJsonResponse(response, 200, { success: true });
    expect(readTenantAuthority(mockWithTenantContext.mock.calls[0][0]).tenantId).toBe('tenant_mk');
    expect(mockDeleteChain.where).toHaveBeenCalledWith({
      type: 'and',
      conditions: [
        { type: 'eq', field: 'endpoint', value: validPushBody.endpoint },
        { type: 'eq', field: 'tenant_id', value: sameEndpointOwner.tenantId },
        { type: 'eq', field: 'user_id', value: sameEndpointOwner.userId },
      ],
    });
  });
});
