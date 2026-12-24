import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ intake: vi.fn(), sales: vi.fn() }));
vi.mock('./public-intake-admission', () => ({
  authorizeOpenPublicIntake: m.intake,
  isPublicCheckoutOpen: m.sales,
}));

import { readPublicOffer } from './public-offer';

const authority = mintTestTenantAuthority('tenant_mk');

describe('public offer', () => {
  beforeEach(() => vi.resetAllMocks());

  it('offers both while both switches are open', async () => {
    m.intake.mockResolvedValue(authority);
    m.sales.mockResolvedValue(true);
    await expect(readPublicOffer('tenant_mk')).resolves.toEqual({
      intakeOpen: true,
      salesOpen: true,
    });
    expect(m.intake).toHaveBeenCalledExactlyOnceWith('tenant_mk');
    expect(m.sales).toHaveBeenCalledExactlyOnceWith(authority);
  });

  it('offers no membership while new sales are closed', async () => {
    m.intake.mockResolvedValue(authority);
    m.sales.mockResolvedValue(false);
    await expect(readPublicOffer('tenant_mk')).resolves.toEqual({
      intakeOpen: true,
      salesOpen: false,
    });
  });

  it('offers nothing and does not ask about sales while the intake is closed', async () => {
    m.intake.mockResolvedValue(null);
    m.sales.mockResolvedValue(true);
    await expect(readPublicOffer(null)).resolves.toEqual({ intakeOpen: false, salesOpen: false });
    expect(m.sales).not.toHaveBeenCalled();
  });
});
