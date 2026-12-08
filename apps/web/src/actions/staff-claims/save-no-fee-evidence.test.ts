import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { saveNoFeeEvidenceCore as saveNoFeeEvidenceCommand } from '@interdomestik/domain-claims/staff-claims/save-no-fee-evidence';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { saveNoFeeEvidence } from '../staff-claims.core';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'user-agent': 'no-fee-test' })),
}));
vi.mock('next/cache', () => ({ revalidatePath: mocks.refresh }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-claims/staff-claims/save-no-fee-evidence', async original => ({
  ...(await original<object>()),
  saveNoFeeEvidenceCore: vi.fn(),
}));

const command = vi.mocked(saveNoFeeEvidenceCommand);
const LOCALES = ['sq', 'en', 'sr', 'mk', 'de'] as const;
const input = { claimId: 'claim-1', reasonCode: 'no_recovery' } as const;
const evidence = { reasonCode: 'no_recovery' as const, documentedAt: '2026-12-01T10:00:00.000Z' };

function expectRefusal(code: string) {
  expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'action.refused',
      actorId: STAFF_A.id,
      entityId: 'staffClaims.saveNoFeeEvidence',
      metadata: { code, basis: 'role', subject: { type: 'claim', id: 'claim-1' } },
    })
  );
}

describe('saveNoFeeEvidence server action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(authorizedSession(STAFF_A));
    mocks.audit.mockResolvedValue({ ok: true });
  });

  afterEach(() => vi.restoreAllMocks());

  it('passes the session authority and only claimId and reasonCode to the domain', async () => {
    const context = authorizedSession(STAFF_A);
    mocks.authorize.mockResolvedValue(context);
    command.mockResolvedValue({ ok: true, evidence });

    expect(await saveNoFeeEvidence(input)).toEqual({ success: true, data: evidence });
    expect(command).toHaveBeenCalledExactlyOnceWith(context.authority, input);
    expect(mocks.refresh.mock.calls.map(([path]) => path)).toEqual(
      LOCALES.map(locale => `/${locale}/staff/claims/claim-1`)
    );
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('revalidates the canonical claim path after a padded-id save', async () => {
    const context = authorizedSession(STAFF_A);
    const padded = { ...input, claimId: ' claim-1 ' };
    mocks.authorize.mockResolvedValue(context);
    command.mockResolvedValue({ ok: true, evidence });

    expect(await saveNoFeeEvidence(padded)).toEqual({ success: true, data: evidence });
    expect(command).toHaveBeenCalledExactlyOnceWith(context.authority, padded);
    expect(mocks.refresh.mock.calls.map(([path]) => path)).toEqual(
      LOCALES.map(locale => `/${locale}/staff/claims/claim-1`)
    );
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('refuses a missing session before the domain command', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.authorize.mockResolvedValue(null);
    expect(await saveNoFeeEvidence(input)).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(command).not.toHaveBeenCalled();
  });

  it.each(['branch_manager', 'admin', 'tenant_admin', 'super_admin', 'agent', 'member'])(
    'records a %s refusal before the domain command',
    async role => {
      mocks.authorize.mockResolvedValue(
        authorizedSession({ ...STAFF_A, role, branchId: 'branch-a' })
      );
      expect(await saveNoFeeEvidence(input)).toMatchObject({ success: false, code: 'FORBIDDEN' });
      expect(command).not.toHaveBeenCalled();
      expectRefusal('FORBIDDEN');
    }
  );

  it.each(['tenantId', 'branchId', 'actorId', 'documentedById', 'role', 'reason', 'authority'])(
    'rejects an injected %s before the domain command',
    async field => {
      expect(await saveNoFeeEvidence({ ...input, [field]: 'injected' } as never)).toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(command).not.toHaveBeenCalled();
    }
  );

  it('rejects a reason code outside the domain list', async () => {
    expect(
      await saveNoFeeEvidence({ claimId: 'claim-1', reasonCode: 'other' } as never)
    ).toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
    expect(command).not.toHaveBeenCalled();
  });

  it('records and conceals a refusal under the claim lock', async () => {
    command.mockResolvedValue({ ok: false, code: 'not_found' });
    expect(await saveNoFeeEvidence(input)).toMatchObject({ success: false, code: 'NOT_FOUND' });
    expectRefusal('FORBIDDEN');
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it.each([
    ['forbidden_role', 'FORBIDDEN'],
    ['invalid_input', 'VALIDATION_ERROR'],
    ['transaction_failed', 'INTERNAL_SERVER_ERROR'],
  ] as const)('maps the domain code %s to %s without a refresh', async (code, expected) => {
    command.mockResolvedValue({ ok: false, code });
    expect(await saveNoFeeEvidence(input)).toMatchObject({ success: false, code: expected });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
