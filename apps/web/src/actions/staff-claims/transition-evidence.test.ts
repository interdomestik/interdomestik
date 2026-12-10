import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  command: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/domain-claims', async original => ({
  ...(await original<object>()),
  writeVehicleTransitionEvidence: mocks.command,
}));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

import { recordVehicleTransitionEvidence } from './transition-evidence';

const input = {
  action: 'record',
  claimId: 'claim-office-vehicle',
  kind: 'service_consent',
  documentId: 'document-paper-consent',
  documentVersion: `document-sha256:${'b'.repeat(64)}`,
  attested: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.audit.mockResolvedValue({ ok: true });
});

describe('vehicle evidence action admission', () => {
  it('refuses an unauthenticated valid request before the writer', async () => {
    mocks.authorize.mockResolvedValue(null);
    expect(await recordVehicleTransitionEvidence(input)).toMatchObject({ success: false });
    expect(mocks.command).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it('supplies the wrapper authority and conceals a domain scope refusal', async () => {
    const authorized = authorizedSession(STAFF_A);
    mocks.authorize.mockResolvedValue(authorized);
    mocks.command.mockResolvedValue({ success: false, error: 'VEHICLE_EVIDENCE_REFUSED' });
    await expect(recordVehicleTransitionEvidence(input)).resolves.toMatchObject({
      success: false,
      code: 'NOT_FOUND',
    });
    expect(mocks.command).toHaveBeenCalledWith(authorized.authority, input);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it('rejects a caller-supplied actor even when the session is valid', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(STAFF_A));
    await expect(
      recordVehicleTransitionEvidence({ ...input, actorId: 'foreign' })
    ).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.command).not.toHaveBeenCalled();
  });
});
