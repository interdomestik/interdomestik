import { describe, expect, it } from 'vitest';
import { validAuthorities } from './outbound-authority-options';
import { recovery, representation } from './claim-case-register.test-fixture';

const now = Date.parse('2026-06-01T00:00:00.000Z');
const revokedHistory = {
  ...recovery,
  id: 'old',
  revokedAt: '2026-02-01T10:00:00.000Z',
  revokedByUserId: 'staff-a',
};
const replacement = {
  ...recovery,
  id: 'new',
  version: 'v2',
  grantedAt: '2026-03-01T00:00:00.000Z',
};
const expiredUnrevoked = { ...representation, expiresAt: '2026-05-01T00:00:00.000Z' };

describe('outbound authority options', () => {
  it('offers only the valid replacement beside revoked history and an expired unrevoked authority', () => {
    expect(
      validAuthorities([revokedHistory, replacement, expiredUnrevoked], now).map(entry => entry.id)
    ).toEqual(['new']);
  });

  it('refuses a future grant and admits an authority that expires later', () => {
    const future = { ...recovery, id: 'future', grantedAt: '2026-07-01T00:00:00.000Z' };
    const later = { ...recovery, id: 'later', expiresAt: '2026-12-01T00:00:00.000Z' };
    expect(validAuthorities([future, later], now).map(entry => entry.id)).toEqual(['later']);
  });
});
