// @vitest-environment node
import { authorizedSession, MEMBER_A, STAFF_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as reviewModule from './review';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), open: vi.fn(), audit: vi.fn() }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('./synthetic-context.server', () => ({ openImportReviews: mocks.open }));

const { listReviewableImports, reviewMemberImport, decideMemberImport, getReviewOutcome } =
  reviewModule;
const portal = { list: vi.fn(), review: vi.fn(), decide: vi.fn(), outcome: vi.fn() };
const target = { entity: 'entity', listId: 'list-1' };
const rejected = { choice: 'rejected', reason: 'duplicate' } as const;
const retained = { ...target, ...rejected, key: 'key', intent: 'intent' };
const attempt = { ...retained, proof: 'proof', confirmed: true } as const;
const load = { mode: 'load', ...target } as const;
const prepare = { mode: 'prepare', ...target, ...rejected, view: 'view' } as const;
const renew = { mode: 'renew', ...retained } as const;
const pages = { pendingPage: 1, historyPage: 1 };
const operations = [
  ['list', () => listReviewableImports(pages)],
  ['load', () => reviewMemberImport(load)],
  ['prepare', () => reviewMemberImport(prepare)],
  ['renew', () => reviewMemberImport(renew)],
  ['decide', () => decideMemberImport(attempt)],
  ['outcome', () => getReviewOutcome(retained)],
] as const;
const ADMIN = { ...STAFF_A, role: 'tenant_admin' };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.audit.mockResolvedValue({ ok: true });
  mocks.authorize.mockResolvedValue(authorizedSession(ADMIN));
  mocks.open.mockResolvedValue(portal);
  for (const operation of Object.values(portal))
    operation.mockResolvedValue({ ok: true, value: { status: 'unknown' } });
});

describe('member import review actions', () => {
  it("exports only the four async functions of a 'use server' module", () => {
    expect(new Set(Object.keys(reviewModule))).toEqual(
      new Set([
        'decideMemberImport',
        'getReviewOutcome',
        'listReviewableImports',
        'reviewMemberImport',
      ])
    );
    for (const value of Object.values(reviewModule))
      expect(value.constructor.name).toBe('AsyncFunction');
  });

  it.each(operations)('admits a primary tenant admin only: %s', async (_name, run) => {
    for (const user of [
      MEMBER_A,
      STAFF_A,
      { ...STAFF_A, role: 'agent' },
      { ...STAFF_A, role: 'admin' },
      { ...STAFF_A, role: 'super_admin' },
      { ...STAFF_A, role: 'branch_manager', branchId: 'branch-a' },
    ]) {
      mocks.authorize.mockResolvedValue(authorizedSession(user));
      expect(await run(), user.role).toMatchObject({ success: false, code: 'FORBIDDEN' });
    }
    mocks.authorize.mockResolvedValue(null);
    expect(await run()).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(mocks.open).not.toHaveBeenCalled();
    mocks.authorize.mockResolvedValue(authorizedSession(ADMIN));
    expect(await run()).toMatchObject({ success: true });
  });

  it.each(['tenantId', 'actor', 'role', 'assignmentId', 'digest', 'decidedBy'])(
    'refuses an injected %s field',
    async field => {
      const extra = { [field]: 'injected' };
      for (const run of [
        () => listReviewableImports({ ...pages, ...extra }),
        () => reviewMemberImport({ ...load, ...extra }),
        () => reviewMemberImport({ ...prepare, ...extra }),
        () => reviewMemberImport({ ...renew, ...extra }),
        () => decideMemberImport({ ...attempt, ...extra }),
        () => getReviewOutcome({ ...retained, ...extra }),
      ])
        expect(await run()).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(mocks.open).not.toHaveBeenCalled();
    }
  );

  it('passes the original request to Billing and requires an explicit confirmation', async () => {
    await reviewMemberImport(renew);
    expect(portal.review).toHaveBeenCalledWith(renew);
    await getReviewOutcome(retained);
    expect(portal.outcome).toHaveBeenCalledWith(retained);
    await decideMemberImport(attempt);
    expect(portal.decide).toHaveBeenCalledWith(attempt);
    const { confirmed: _confirmed, ...unconfirmed } = attempt;
    for (const input of [unconfirmed, { ...attempt, confirmed: false }])
      expect(await decideMemberImport(input as never)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(portal.decide).toHaveBeenCalledOnce();
  });

  it.each([
    ['invalid', 'VALIDATION_ERROR'],
    ['stale', 'IMPORT_PROOF_STALE'],
    ['conflict', 'IMPORT_CONFLICT'],
    ['unknown', 'IMPORT_OUTCOME_UNKNOWN'],
    ['import_unavailable', 'SERVICE_UNAVAILABLE'],
    ['forbidden', 'NOT_FOUND'],
  ])('keeps %s distinct as %s', async (code, expected) => {
    portal.decide.mockResolvedValue({ ok: false, code });
    expect(await decideMemberImport(attempt)).toEqual({
      success: false,
      code: expected,
      error: expect.any(String),
    });
  });

  it('separates a lost session from an unavailable fixture', async () => {
    mocks.open.mockResolvedValue('forbidden');
    expect(await listReviewableImports(pages)).toMatchObject({ code: 'NOT_FOUND' });
    mocks.open.mockResolvedValue('unavailable');
    expect(await listReviewableImports(pages)).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(portal.list).not.toHaveBeenCalled();
  });

  it('keeps selectors and proof references out of the refusal record', async () => {
    portal.decide.mockResolvedValue({ ok: false, code: 'forbidden' });
    await decideMemberImport({ ...attempt, listId: 'secret-list' });
    expect(mocks.audit).toHaveBeenCalled();
    expect(JSON.stringify(mocks.audit.mock.calls.map(([event]) => event.metadata))).not.toMatch(
      /secret-list|duplicate|intent|proof/u
    );
  });
});
