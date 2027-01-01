// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { describePilotRoles } from './pilot-role-matrix.fixture';

describe('WP-16 market fixtures', () => {
  const ks = describePilotRoles('wp16-fixture', 'ks');
  const mk = describePilotRoles('wp16-fixture', 'mk');

  it('seeds an MK operating tenant and an XK foreign tenant', () => {
    expect(mk.home).toMatch(/^tenant_mk-/u);
    expect(mk.foreign).toMatch(/^tenant_ks-/u);
    expect(mk.tenants.map(({ id, countryCode, currency }) => [id, countryCode, currency])).toEqual([
      [mk.home, 'MK', 'MKD'],
      [mk.foreign, 'XK', 'EUR'],
    ]);
    expect(ks.tenants.map(({ countryCode }) => countryCode)).toEqual(['XK', 'XK']);
  });

  it('uses distinct actors and case IDs with the office actors in the matching branches', () => {
    for (const name of [
      'employee',
      'companyContact',
      'agent',
      'staff',
      'branchManager',
      'admin',
    ] as const) {
      expect(mk.actors[name].id).not.toBe(ks.actors[name].id);
      expect(mk.actors[name].tenantId).toBe(mk.home);
    }
    for (const name of ['agent', 'staff', 'branchManager'] as const) {
      expect(mk.actors[name].branchId).toBe(mk.branch.own);
    }
    expect(mk.actors.foreignStaff).toMatchObject({
      tenantId: mk.foreign,
      branchId: mk.branch.foreign,
    });
    expect(mk.cases.submitted.claimId).not.toBe(ks.cases.submitted.claimId);
    expect(mk.cases.foreign.claimId).not.toBe(ks.cases.foreign.claimId);
  });
});
