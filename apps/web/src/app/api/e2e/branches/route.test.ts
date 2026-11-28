// @vitest-environment node
import { expectResponse, mocks, request } from '@/lib/__fixtures__/safe-route/test-support';
import { authorizedSession, MEMBER_A } from '@/test/safe-action-harness';
import { beforeEach, expect, it, vi } from 'vitest';
import { handleE2EBranchOperation } from './_core';
import { POST } from './route';

vi.mock('next/navigation', async importOriginal => importOriginal());
vi.mock('./_core', async importOriginal => {
  const core = await importOriginal<typeof import('./_core')>();
  return { ...core, handleE2EBranchOperation: vi.fn(core.handleE2EBranchOperation) };
});

const admin = authorizedSession({ ...MEMBER_A, id: 'admin-a', role: 'admin' });
const member = authorizedSession(MEMBER_A);
const secret = 'test-e2e-branch-secret';
const update = { action: 'update', name: 'Fixture branch', code: 'FIXTURE' };
const create = { ...update, action: 'create', expectedTenant: MEMBER_A.tenantId };

function post(operation: unknown) {
  return POST(
    request({ body: JSON.stringify({ operation }), headers: { 'x-e2e-secret': secret } })
  );
}

beforeEach(() => {
  vi.mocked(handleE2EBranchOperation).mockClear();
  vi.stubEnv('E2E_API_SECRET', secret);
  mocks.authorize.mockResolvedValue(admin);
});

it('returns 404 and runs no branch operation without the e2e secret', async () => {
  for (const header of ['', 'incorrect']) {
    await expect(POST(request({ body: '{', headers: { 'x-e2e-secret': header } }))).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;404'
    );
  }
  expect(mocks.authorize).not.toHaveBeenCalled();
  expect(handleE2EBranchOperation).not.toHaveBeenCalled();
});

it.each([create, update])('denies $action without a session', async body => {
  mocks.authorize.mockResolvedValue(null);
  await expectResponse(await post(body), 401, 'UNAUTHORIZED');
  expect(handleE2EBranchOperation).not.toHaveBeenCalled();
});

it.each([create, update])('denies $action with a member session', async body => {
  mocks.authorize.mockResolvedValue(member);
  await expectResponse(await post(body), 403, 'FORBIDDEN');
  expect(handleE2EBranchOperation).not.toHaveBeenCalled();
});

it('refuses a foreign tenant before the branch transaction', async () => {
  await expectResponse(
    await post({ ...create, expectedTenant: 'tenant-b' }),
    403,
    'FORBIDDEN_SCOPE_MISMATCH'
  );
  expect(mocks.values).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'action.refused',
      tenantId: admin.session.user.tenantId,
      actorId: admin.session.user.id,
    })
  );
});

it.each([
  ['missing create tenant', { ...create, expectedTenant: undefined }],
  ['malformed name', { ...create, name: 42 }],
  ['malformed activation flag', { ...create, isActive: 'false' }],
  ['injected create identity', { ...create, userId: 'other-user', role: 'super_admin' }],
  ['injected update tenant', { ...update, tenantId: 'tenant-b' }],
  ['a create-only update field', { ...update, isActive: false }],
])('refuses %s before calling the writer', async (_label, body) => {
  await expectResponse(await post(body), 400, 'VALIDATION_ERROR');
  expect(handleE2EBranchOperation).not.toHaveBeenCalled();
});

it('refuses invalid JSON before calling the writer', async () => {
  await expectResponse(
    await POST(request({ body: '{', headers: { 'x-e2e-secret': secret } })),
    400,
    'VALIDATION_ERROR'
  );
  expect(handleE2EBranchOperation).not.toHaveBeenCalled();
});

it.each([create, update])('passes parsed $action and admin authority to the writer', async body => {
  vi.mocked(handleE2EBranchOperation).mockResolvedValueOnce({ success: true });
  const response = await post(body);
  await expectResponse(response, 200);
  expect(await response.json()).toEqual({ success: true });
  expect(handleE2EBranchOperation).toHaveBeenCalledExactlyOnceWith(
    body,
    expect.objectContaining({ authority: admin.authority, tenantId: admin.session.user.tenantId })
  );
});
