// @vitest-environment node
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { ROLES, type Role } from '@interdomestik/shared-auth';
import { expect, it, vi } from 'vitest';

import { expectAudit, expectResponse, mocks } from './__fixtures__/safe-route/test-support';
import {
  acceptance,
  caller,
  form,
  post,
  preflight,
  SEARCH,
  unread,
} from './__fixtures__/safe-route/multipart.fixture';
import { actionFailure, ActionDefinitionError, markTargetRefused } from './safe-action';
import { defineRoute } from './safe-route';

const decisions = {
  admin: 'office',
  staff: 'office',
  tenant_admin: 'office',
  super_admin: 'office',
  member: 'self',
  global_support: 'deny',
  auditor: 'deny',
  agent: 'deny',
  branch_manager: 'deny',
} satisfies Record<Role, 'office' | 'self' | 'deny'>;

it('classifies the complete role catalogue', () => {
  expect(new Set(Object.keys(decisions))).toEqual(new Set(Object.values(ROLES)));
});

it.each([...Object.entries(decisions), ['user', 'self']])(
  'selects %s exactly once as %s',
  async (role, branch) => {
    const session = caller(role);
    mocks.authorize.mockResolvedValueOnce(session);
    if (branch === 'deny') {
      const { response, pull } = unread();
      await expectResponse(await response, 403, 'FORBIDDEN');
      expect(pull).not.toHaveBeenCalled();
      expect(preflight).not.toHaveBeenCalled();
      expect(mocks.values).toHaveBeenCalledOnce();
    } else {
      await expectResponse(await post(), 200);
      const ctx = expect.objectContaining({
        authority: session.authority,
        session: session.session,
      });
      expect(preflight).toHaveBeenCalledExactlyOnceWith(
        { branch, claimId: 'CLAIM_A', branchId: 'branch-a' },
        ctx
      );
      expect(mocks.body).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ branch }), ctx);
      expect(mocks.body.mock.calls[0][1]).toBe(preflight.mock.calls[0][1]);
      expect(acceptance).toHaveBeenCalledTimes(branch === 'self' ? 1 : 0);
    }
    expect(mocks.authorize).toHaveBeenCalledOnce();
  }
);

it.each([null, '', 'jurist', 'finance', 'future', ' staff ', 'constructor'])(
  'denies unclassified raw role %s before any case lookup',
  async role => {
    mocks.authorize.mockResolvedValueOnce(caller(role));
    const { response, pull } = unread();
    await expectResponse(await response, 403);
    expect(pull).not.toHaveBeenCalled();
    expect(preflight).not.toHaveBeenCalled();
    expect(mocks.body).not.toHaveBeenCalled();
  }
);

it.each(['userId', 'branchId', 'role', 'accessTenantId', 'tenantId', 'purpose'] as const)(
  'refuses mismatched authority %s before preflight',
  async key => {
    const { session } = caller();
    const user = session.user;
    const authority = mintTestTenantAuthority(key === 'tenantId' ? 'tenant-b' : user.tenantId, {
      userId: key === 'userId' ? 'other' : user.id,
      role: key === 'role' ? 'member' : user.role,
      branchId: key === 'branchId' ? null : user.branchId,
      accessTenantId: key === 'accessTenantId' ? 'tenant-b' : user.tenantId,
      purpose: key === 'purpose' ? 'test' : 'session',
    });
    mocks.authorize.mockResolvedValueOnce({ authority, session });
    const { response, pull } = unread();
    await expectResponse(await response, 403);
    expect(mocks.values).not.toHaveBeenCalled();
    expect(preflight).not.toHaveBeenCalled();
    expect(pull).not.toHaveBeenCalled();
  }
);

it.each([
  '',
  '?claimId=',
  '?claimId=.',
  '?claimId=c&claimId=c',
  '?claimId=c&tenantId=other',
  '?claimId=a%2Fb',
  '?claimId=c&intent=do-not-log',
])('requires a single external selector before any bytes for %s', async search => {
  const { response, pull } = unread(search);
  await expectResponse(await response, 400);
  expect(pull).not.toHaveBeenCalled();
  expect(preflight).not.toHaveBeenCalled();
  expect(JSON.stringify(mocks.values.mock.calls)).not.toContain('do-not-log');
});

it.each(['member', 'user'])('requires %s acceptance before checking case scope', async role => {
  const session = caller(role);
  mocks.authorize.mockResolvedValueOnce(session);
  acceptance.mockResolvedValueOnce(actionFailure('acceptance_required'));
  const { response, pull } = unread();
  await expectResponse(await response, 403);
  expect(acceptance).toHaveBeenCalledExactlyOnceWith(session.authority);
  expect(preflight).not.toHaveBeenCalled();
  expect(pull).not.toHaveBeenCalled();
  expectAudit(session, 'fixtures.multipart', 'FORBIDDEN', 'self', { type: 'claim', id: 'unknown' });
});

it.each([
  ['origin', 403],
  ['anonymous', 401],
  ['limited', 429],
  ['unavailable', 503],
] as const)('refuses %s without bytes or a tenant audit', async (scenario, status) => {
  if (scenario === 'anonymous') mocks.authorize.mockResolvedValueOnce(null);
  if (status === 429 || status === 503)
    mocks.limit.mockResolvedValueOnce(new Response(null, { status }));
  const { response, pull } = unread(
    SEARCH,
    scenario === 'origin' ? { Origin: 'https://foreign.example.test' } : {}
  );
  await expectResponse(await response, status);
  expect(mocks.authorize).toHaveBeenCalledTimes(scenario === 'anonymous' ? 1 : 0);
  expect(mocks.values).not.toHaveBeenCalled();
  expect(pull).not.toHaveBeenCalled();
  expect(preflight).not.toHaveBeenCalled();
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('CLAIM_A');
});

it.each([
  ['NOT_FOUND', 404],
  ['FORBIDDEN', 403],
  ['CONFLICT', 409],
  ['SERVICE_UNAVAILABLE', 503],
] as const)('stops office preflight on %s without self fallback', async (code, status) => {
  const session = caller();
  mocks.authorize.mockResolvedValueOnce(session);
  preflight.mockResolvedValueOnce(actionFailure(code, 'hidden'));
  const { response, pull } = unread();
  await expectResponse(await response, status, code);
  expect(preflight).toHaveBeenCalledOnce();
  expect(acceptance).not.toHaveBeenCalled();
  expect(mocks.body).not.toHaveBeenCalled();
  expect(pull).not.toHaveBeenCalled();
  expectAudit(session, 'fixtures.multipart', code, 'role', { type: 'claim', id: 'unknown' });
});

it('denies a foreign case with the admitted tenant and records only the true concealed reason', async () => {
  const session = caller('member', 'tenant-b');
  mocks.authorize.mockResolvedValueOnce(session);
  preflight.mockImplementationOnce(async (_input, ctx) =>
    ctx.tenantId === 'tenant-a'
      ? true
      : actionFailure('FORBIDDEN', 'private', { conceal: 'NOT_FOUND', reason: 'cross_tenant' })
  );
  const { response, pull } = unread();
  await expectResponse(await response, 404, 'NOT_FOUND');
  expectAudit(session, 'fixtures.multipart', 'FORBIDDEN', 'self', { type: 'claim', id: 'unknown' });
  expect(mocks.values.mock.calls[0][0].metadata.reason).toBe('cross_tenant');
  expect(pull).not.toHaveBeenCalled();
});

it('answers a marked preflight refusal like the plain one and records the marked case', async () => {
  const session = caller();
  mocks.authorize.mockResolvedValueOnce(session);
  const denied = actionFailure('FORBIDDEN', 'x', { conceal: 'NOT_FOUND', reason: 'cross_tenant' });
  preflight.mockResolvedValueOnce(markTargetRefused(denied, { type: 'claim', id: 'CLAIM_A' }));
  const { response, pull } = unread();
  await expectResponse(await response, 404, 'NOT_FOUND');
  expect(mocks.values).toHaveBeenCalledOnce();
  expectAudit(session, 'fixtures.multipart', 'FORBIDDEN', 'role', { type: 'claim', id: 'CLAIM_A' });
  expect(mocks.values.mock.calls[0][0].metadata.reason).toBe('cross_tenant');
  expect(pull).not.toHaveBeenCalled();
});

it('distinguishes an unavailable session service from an anonymous request', async () => {
  mocks.authorize.mockRejectedValueOnce(new Error('session service unavailable'));
  const { response, pull } = unread();
  await expectResponse(await response, 503, 'SERVICE_UNAVAILABLE');
  expect(pull).not.toHaveBeenCalled();
  expect(preflight).not.toHaveBeenCalled();
  expect(mocks.values).not.toHaveBeenCalled();
});

it('requires explicit preflight approval and fails closed on a dependency error', async () => {
  preflight.mockResolvedValueOnce(undefined as never).mockRejectedValueOnce(new Error('private'));
  for (let i = 0; i < 2; i++) {
    const { response, pull } = unread();
    await expectResponse(await response, 503, 'SERVICE_UNAVAILABLE');
    expect(pull).not.toHaveBeenCalled();
  }
  expect(mocks.body).not.toHaveBeenCalled();
});

it('audits a handler conflict once under the admitted claim without request content', async () => {
  const session = caller();
  mocks.authorize.mockResolvedValueOnce(session);
  mocks.body.mockResolvedValueOnce(actionFailure('CONFLICT', 'private'));
  await expectResponse(await post(), 409, 'CONFLICT');
  expectAudit(session, 'fixtures.multipart', 'CONFLICT', 'role', { type: 'claim', id: 'CLAIM_A' });
  expect(JSON.stringify(mocks.values.mock.calls)).not.toMatch(/private|test.pdf|%PDF/u);
});

it('replaces a denial with 503 when the audit insert throws a framework signal', async () => {
  mocks.values.mockRejectedValueOnce(new Error('NEXT_REDIRECT'));
  preflight.mockResolvedValueOnce(actionFailure('NOT_FOUND'));
  await expectResponse(await post(), 503, 'SERVICE_UNAVAILABLE');
  expect(mocks.values).toHaveBeenCalledOnce();
  expect(console.error).toHaveBeenCalledOnce();
});

it.each(['preflight', 'validation', 'handler'])(
  'replaces a %s denial with 503 on audit failure',
  async stage => {
    mocks.values.mockRejectedValueOnce(new Error('sensitive audit error'));
    if (stage === 'preflight') preflight.mockResolvedValueOnce(actionFailure('NOT_FOUND'));
    if (stage === 'handler') mocks.body.mockResolvedValueOnce(actionFailure('CONFLICT'));
    const data = form();
    if (stage === 'validation') data.append('extra', 'sensitive');
    await expectResponse(await post(data), 503, 'SERVICE_UNAVAILABLE');
    expect(mocks.body).toHaveBeenCalledTimes(stage === 'handler' ? 1 : 0);
    expect(mocks.values).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      '[SafeRoute] mandatory refusal audit unavailable',
      {
        operation: 'fixtures.multipart',
        code: { preflight: 'NOT_FOUND', validation: 'VALIDATION_ERROR', handler: 'CONFLICT' }[
          stage
        ],
        errorName: 'Error',
        correlationId: expect.any(String),
      }
    );
    expect(mocks.capture).not.toHaveBeenCalled();
  }
);

it.each([
  { mode: 'other' },
  { method: 'PUT' },
  { basis: { kind: 'self' } },
  { basis: { kind: 'role', roles: ['staff'] } },
  { basis: { kind: 'officeOrSelf', roles: ['agent'] } },
  { subject: { type: 'claim', from: 'body.claimId' } },
  { rateLimit: undefined },
  { body: {} },
  { query: {} },
  { maxBodyBytes: 1 },
  { preflight: undefined },
])('rejects incomplete or widened multipart declarations %j', fields => {
  const definition = {
    name: 'fixture.bad',
    mode: 'multipart',
    method: 'POST',
    basis: { kind: 'officeOrSelf' },
    subject: { type: 'claim', from: 'query.claimId' },
    rateLimit: { limit: 4, windowSeconds: 30 },
    preflight,
    handler: mocks.body,
  } as const;
  expect(() => defineRoute(Object.assign({}, definition, fields))).toThrow(ActionDefinitionError);
});
