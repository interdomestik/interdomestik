import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  authorizeOpenPublicIntake,
  isPublicCheckoutOpen,
  readPublicOffer,
} from './public-intake-admission';

const m = vi.hoisted(() => ({
  authorize: vi.fn(),
  transaction: vi.fn(),
  read: vi.fn(),
  capture: vi.fn(),
}));
vi.mock('@interdomestik/database', () => ({
  authorizePublicSiteTenant: m.authorize,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: m.transaction,
}));
vi.mock('@interdomestik/database/pilot-switch', () => ({ readPilotSwitch: m.read }));
vi.mock('@sentry/nextjs', () => ({ captureException: m.capture }));

const authority = mintTestTenantAuthority('tenant_mk');
const tx = {};

describe('public intake authority', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.authorize.mockResolvedValue(authority);
    m.transaction.mockImplementation((_, effect) => effect(tx));
  });

  it('returns the same authorized capability used for both reads', async () => {
    m.read.mockResolvedValue({ state: 'open' });
    await expect(authorizeOpenPublicIntake('tenant_mk')).resolves.toBe(authority);
    await expect(isPublicCheckoutOpen(authority)).resolves.toBe(true);
    expect(m.transaction.mock.calls.map(([token]) => token)).toEqual([authority, authority]);
    expect(m.read.mock.calls).toEqual([
      [tx, 'tenant_mk', 'public_intake'],
      [tx, 'tenant_mk', 'new_sales'],
    ]);
  });

  it('refuses absent and closed tenants', async () => {
    await expect(authorizeOpenPublicIntake(null)).resolves.toBeNull();
    expect(m.authorize).not.toHaveBeenCalled();
    m.authorize.mockResolvedValueOnce(null);
    await expect(authorizeOpenPublicIntake('tenant_mk')).resolves.toBeNull();
    expect(m.transaction).not.toHaveBeenCalled();
    m.read.mockResolvedValue({ state: 'closed' });
    await expect(authorizeOpenPublicIntake('tenant_mk')).resolves.toBeNull();
    await expect(isPublicCheckoutOpen(authority)).resolves.toBe(false);
  });

  it.each([
    { publicIntake: 'open', newSales: 'closed' },
    { publicIntake: 'closed', newSales: 'open' },
  ])(
    'uses independent switches when intake is $publicIntake and sales are $newSales',
    async ({ publicIntake, newSales }) => {
      m.read.mockImplementation(async (_transaction, _tenantId, key) => ({
        state: key === 'public_intake' ? publicIntake : newSales,
      }));

      await expect(authorizeOpenPublicIntake('tenant_mk')).resolves.toBe(
        publicIntake === 'open' ? authority : null
      );
      await expect(isPublicCheckoutOpen(authority)).resolves.toBe(newSales === 'open');
      expect(m.transaction.mock.calls.map(([token]) => token)).toEqual([authority, authority]);
      expect(m.read.mock.calls).toEqual([
        [tx, 'tenant_mk', 'public_intake'],
        [tx, 'tenant_mk', 'new_sales'],
      ]);
    }
  );

  it.each([
    {
      publicIntake: 'open',
      newSales: 'open',
      expected: { intakeOpen: true, salesOpen: true },
    },
    {
      publicIntake: 'open',
      newSales: 'closed',
      expected: { intakeOpen: true, salesOpen: false },
    },
    {
      publicIntake: 'closed',
      newSales: 'open',
      expected: { intakeOpen: false, salesOpen: false },
    },
  ])(
    'offers new sales only with an open intake: $publicIntake, $newSales',
    async ({ expected, newSales, publicIntake }) => {
      m.read.mockImplementation(async (_transaction, _tenantId, key) => ({
        state: key === 'public_intake' ? publicIntake : newSales,
      }));
      await expect(readPublicOffer('tenant_mk')).resolves.toEqual(expected);
      await expect(readPublicOffer(null)).resolves.toEqual({ intakeOpen: false, salesOpen: false });
    }
  );

  it('refuses when tenant authority could not be issued before reading either switch', async () => {
    const error = new Error('test authority failure');
    m.authorize.mockRejectedValueOnce(error);

    await expect(authorizeOpenPublicIntake('tenant_mk')).resolves.toBeNull();
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.read).not.toHaveBeenCalled();
    expect(m.capture).toHaveBeenCalledExactlyOnceWith(error, {
      tags: { operation: 'pilot.publicIntakeAdmission' },
    });
  });

  it('records read failures and closes', async () => {
    const error = new Error('test read failure');
    m.read.mockRejectedValue(error);
    await expect(authorizeOpenPublicIntake('tenant_mk')).resolves.toBeNull();
    await expect(isPublicCheckoutOpen(authority)).resolves.toBe(false);
    expect(m.capture).toHaveBeenCalledTimes(2);
    expect(m.capture).toHaveBeenCalledWith(error, expect.any(Object));
  });
});
