import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  create: vi.fn(),
  listOffice: vi.fn(),
  listAgent: vi.fn(),
  record: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-claims/office-agent-contact', () => ({
  requestAgentContact: mocks.create,
  listOfficeAgentContactRequests: mocks.listOffice,
  listOpenAgentContactRequests: mocks.listAgent,
  recordAgentContactOutcome: mocks.record,
}));

import {
  loadAgentContactRequests,
  loadOfficeAgentContactRequests,
  recordAgentContactOutcome,
  requestAgentContact,
} from './office-agent-contact';

const officeInput = { caseId: 'case-1', createKey: '00000000-0000-4000-8000-000000000121' };
const requestId = '0eeb919c-afd2-4c61-b5ee-72b853420f74';
const agent = { id: 'agent-1', role: 'agent', tenantId: 'tenant-a' };
const staff = { ...STAFF_A, branchId: 'branch-a' };
const outcome = { requestId, outcome: 'contacted', note: 'Client reached' } as const;

describe('Office-to-agent contact actions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(authorizedSession(staff));
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it.each(['staff', 'branch_manager'])('uses only the verified authority as %s', async role => {
    const granted = authorizedSession({ ...staff, role });
    mocks.authorize.mockResolvedValue(granted);
    mocks.create.mockResolvedValue({ success: true, requestId });

    expect(await requestAgentContact(officeInput)).toEqual({ success: true, data: { requestId } });
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(granted.authority, officeInput);
  });

  it.each(['agent', 'member', 'tenant_admin', 'admin', 'super_admin'])(
    'conceals the %s role refusal and leaves the command untouched',
    async role => {
      mocks.authorize.mockResolvedValue(authorizedSession({ ...staff, role }));

      expect(await requestAgentContact(officeInput)).toMatchObject({
        success: false,
        code: 'NOT_FOUND',
      });
      expect(mocks.create).not.toHaveBeenCalled();
    }
  );

  it('uses the same public result for an unknown or out-of-scope case', async () => {
    mocks.listOffice.mockResolvedValue({ success: false, error: 'not_found' });

    expect(await loadOfficeAgentContactRequests({ caseId: 'other-case' })).toMatchObject({
      success: false,
      code: 'NOT_FOUND',
    });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'action.refused' }));
  });

  it.each(['memberId', 'tenantId', 'agentId', 'contact', 'claimTitle'])(
    'rejects an office input containing %s',
    async field => {
      expect(await requestAgentContact({ ...officeInput, [field]: 'injected' })).toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(mocks.create).not.toHaveBeenCalled();
    }
  );

  it('projects agent reads without office, claim or note fields', async () => {
    const granted = authorizedSession(agent);
    const row = { id: requestId, name: 'Synthetic Member', email: 'member@example.test' };
    mocks.authorize.mockResolvedValue(granted);
    mocks.listAgent.mockResolvedValue({
      success: true,
      data: { requests: [{ ...row, claimId: 'private', note: 'private' }], nextCursor: null },
    });

    expect(await loadAgentContactRequests({})).toEqual({
      success: true,
      data: { requests: [row], nextCursor: null },
    });
    expect(mocks.listAgent).toHaveBeenCalledExactlyOnceWith(granted.authority, {});
  });

  it.each([
    ['request', staff, mocks.create, () => requestAgentContact(officeInput)],
    ['outcome', agent, mocks.record, () => recordAgentContactOutcome(outcome)],
  ])('refreshes the route after a saved %s, and only then', async (_name, who, command, run) => {
    mocks.authorize.mockResolvedValue(authorizedSession(who));
    command.mockResolvedValueOnce({ success: false, error: 'not_found' });
    expect(await run()).toMatchObject({ success: false });
    expect(refresh).not.toHaveBeenCalled();
    command.mockResolvedValueOnce({ success: true, requestId });
    expect(await run()).toMatchObject({ success: true });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('passes only the submitted fields to the owning command and returns no note', async () => {
    const granted = authorizedSession(agent);
    mocks.authorize.mockResolvedValue(granted);
    mocks.record.mockResolvedValue({ success: true, requestId, note: 'private' });

    const submitted = { ...outcome, note: ' Client reached ' };
    expect(await recordAgentContactOutcome(submitted)).toEqual({
      success: true,
      data: { requestId },
    });
    expect(mocks.record).toHaveBeenCalledExactlyOnceWith(granted.authority, submitted);
  });

  it.each([
    { ...outcome, claimId: 'injected' },
    { ...outcome, note: '' },
    { ...outcome, note: 'x'.repeat(241) },
    { ...outcome, outcome: 'deferred' },
  ])('rejects a malformed outcome or field injection', async input => {
    mocks.authorize.mockResolvedValue(authorizedSession(agent));

    expect(await recordAgentContactOutcome(input as typeof outcome)).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.record).not.toHaveBeenCalled();
  });
});
