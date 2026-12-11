// @vitest-environment node
import { expectResponse, mocks, request } from '@/lib/__fixtures__/safe-route/test-support';
import { authorizedSession, MEMBER_A } from '@/test/safe-action-harness';
import type { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { handleE2EBranchOperation } from './_core';
import { POST } from './route';

vi.mock('next/navigation', importOriginal => importOriginal());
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
  stubRuntime({ NODE_ENV: 'test', ...loopbackDatabase });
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

const loopbackDatabase = {
  DATABASE_URL: 'postgres://fixture@127.0.0.1/test',
  DATABASE_URL_RLS: 'postgres://runtime@127.0.0.1/test',
};
const localE2e = {
  ...loopbackDatabase,
  NODE_ENV: 'production',
  PLAYWRIGHT: '1',
  INTERDOMESTIK_LOCAL_E2E: '1',
};

function stubRuntime(env: Record<string, string>) {
  for (const name of [
    'VERCEL',
    'VERCEL_URL',
    'VERCEL_ENV',
    'VERCEL_TARGET_ENV',
    'INTERDOMESTIK_PRODUCTION',
    'INTERDOMESTIK_DEPLOY_ENV',
    'PLAYWRIGHT',
    'INTERDOMESTIK_LOCAL_E2E',
    'DATABASE_URL',
    'DATABASE_URL_RLS',
    'SEED_TARGET_CONFIRM',
  ]) {
    vi.stubEnv(name, undefined);
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

it.each([
  ['production signal', { ...localE2e, INTERDOMESTIK_PRODUCTION: '1' }],
  ['VERCEL_ENV production', { ...localE2e, VERCEL: '1', VERCEL_ENV: 'production' }],
  ['target production', { ...localE2e, VERCEL_TARGET_ENV: 'production' }],
  ['deploy env production', { ...localE2e, INTERDOMESTIK_DEPLOY_ENV: 'production' }],
  ['standalone next start', { NODE_ENV: 'production', ...loopbackDatabase }],
  ['hosted without an environment label', { ...localE2e, VERCEL: '1' }],
  ['hosted preview', { VERCEL: '1', VERCEL_ENV: 'preview' }],
  ['hosted preview with local E2E marker', { ...localE2e, VERCEL: '1', VERCEL_ENV: 'preview' }],
  ['local E2E without an admin database URL', { ...localE2e, DATABASE_URL: '' }],
  ['local E2E without an RLS database URL', { ...localE2e, DATABASE_URL_RLS: '' }],
  [
    'local E2E with a remote database',
    { ...localE2e, DATABASE_URL: 'postgres://fixture@outside.invalid/db' },
  ],
  [
    'local E2E with a remote RLS database',
    { ...localE2e, DATABASE_URL_RLS: 'postgres://runtime@outside.invalid/db' },
  ],
  ['local E2E with a malformed RLS database URL', { ...localE2e, DATABASE_URL_RLS: 'invalid' }],
  [
    'local E2E with an explicit staging target',
    { ...localE2e, INTERDOMESTIK_DEPLOY_ENV: 'staging' },
  ],
])('returns 404 before the secret check outside local runtimes: %s', async (_label, env) => {
  stubRuntime(env);
  await expect(post(update)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  expect(mocks.authorize).not.toHaveBeenCalled();
  expect(handleE2EBranchOperation).not.toHaveBeenCalled();
});

it('decides the runtime before it reads any request header', async () => {
  stubRuntime({ ...localE2e, INTERDOMESTIK_PRODUCTION: '1' });
  const headersGet = vi.fn(() => {
    throw new Error('the secret header was read in a closed runtime');
  });
  const closedRequest = { headers: { get: headersGet } } as unknown as NextRequest;
  await expect(POST(closedRequest)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  expect(headersGet).not.toHaveBeenCalled();
  expect(mocks.authorize).not.toHaveBeenCalled();
});

it.each([
  ['built local E2E on loopback', localE2e],
  ['development on loopback', { NODE_ENV: 'development', ...loopbackDatabase }],
])('stays open with the secret for %s', async (_label, env) => {
  stubRuntime(env);
  vi.mocked(handleE2EBranchOperation).mockResolvedValueOnce({ success: true });
  await expectResponse(await post(update), 200);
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
