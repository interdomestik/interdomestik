import { describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  reserveCommercialAction: vi.fn(),
  findExistingReservation: vi.fn(),
  completeCommercialActionReservation: vi.fn(),
  releaseCommercialActionReservation: vi.fn(),
}));
vi.mock('./commercial-action-idempotency-storage', () => storage);

import { buildCaseWriteReplay } from './commercial-action-idempotency';

const action = 'staff-claims.save-escalation-agreement';

describe('buildCaseWriteReplay', () => {
  it('builds no key without an idempotency key', () => {
    expect(buildCaseWriteReplay({ action, idempotencyKey: null, requestFingerprint: {} })).toBe(
      undefined
    );
  });

  it('only describes the key: nothing is reserved or read before the case command runs', () => {
    const replay = buildCaseWriteReplay({
      action,
      idempotencyKey: 'key-1',
      requestFingerprint: { claimId: 'claim-1', feePercentage: 15 },
    });

    expect(replay).toEqual({
      action,
      idempotencyKey: 'key-1',
      requestFingerprintHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      scopeConflict: expect.objectContaining({
        success: false,
        code: 'IDEMPOTENCY_SCOPE_CONFLICT',
      }),
      reusedKey: expect.objectContaining({ success: false, code: 'IDEMPOTENCY_KEY_REUSED' }),
      inProgress: expect.objectContaining({ success: false, code: 'IDEMPOTENCY_IN_PROGRESS' }),
    });
    for (const operation of Object.values(storage)) expect(operation).not.toHaveBeenCalled();
  });

  it('fingerprints the business input independently of key order', () => {
    const hash = (requestFingerprint: unknown) =>
      buildCaseWriteReplay({ action, idempotencyKey: 'key-1', requestFingerprint })
        ?.requestFingerprintHash;

    expect(hash({ claimId: 'claim-1', feePercentage: 15 })).toBe(
      hash({ feePercentage: 15, claimId: 'claim-1' })
    );
    expect(hash({ claimId: 'claim-1', feePercentage: 15 })).not.toBe(
      hash({ claimId: 'claim-1', feePercentage: 20 })
    );
  });
});
