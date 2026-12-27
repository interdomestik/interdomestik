import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, vi, type Mock } from 'vitest';
import { fixtureEvidence, registeredFixture } from './fixture.server';
import { importMac } from './mac.server';
import { Refusal, type Population, type Scope, type SyntheticEvidence } from './protocol.server';
import type { PortalContext } from './staff-contract.server';
import { vectorKey } from './__tests__/synthetic.test-support';

// Shared facts of the portal unit tests: the registered KS fixture and one complete population.
export const tenant = 'tenant_ks';
export const fixture = registeredFixture(tenant)!;
export const [{ id: entity }] = fixture.entities;
export const [staff, peer, brokerWriter] = fixture.writers;
export const at = new Date('2026-12-20T09:00:00Z');
export const authorityOf = (userId = staff, role = 'staff', home = tenant): TenantAuthority =>
  mintTestTenantAuthority(home, { purpose: 'session', userId, role });
export const live: Mock<SyntheticEvidence['live']> = vi.fn();
export const context = (
  session = 'session-a',
  authority: TenantAuthority = authorityOf()
): PortalContext => ({
  authority,
  session,
  live,
});
export const DIRECT = 0;
export const BROKER = 4;
export const COMPANY = 6;

export const grantFor = (index: number) => {
  const { entity: scopeEntity, target } = fixture.scopes[index];
  return {
    id: `assignment-${index}`,
    entity: scopeEntity,
    source: target.source,
    sponsor: target.sponsor,
  };
};
export const [directScope, brokerScope, companyScope] = fixture.scopes;
export function population(patch: Partial<Population> = {}): Population {
  return {
    at,
    complete: true,
    assignments: [0, 1, 2].map(grantFor),
    reservations: [],
    years: [
      { id: companyScope.target.year!, entity, sponsor: companyScope.target.sponsor!, limit: 2 },
    ],
    predecessor: null,
    ...patch,
  };
}
export const mac = () => importMac(tenant)!;
export function claim(
  index: number,
  scope = directScope,
  patch: Partial<Population['reservations'][number]> = {}
): Population['reservations'][number] {
  return {
    entity,
    origin: scope.target.origin,
    source: scope.target.source,
    sponsor: scope.target.sponsor,
    year: scope.target.year,
    alias: mac()('alias', fixture.rows[index].row.email),
    member: null,
    submitter: staff,
    released: false,
    slot: null,
    ...patch,
  };
}
export function scope(): Scope {
  return {
    tenant,
    entity,
    actor: staff,
    role: 'staff',
    authority: authorityOf(),
    provider: fixtureEvidence(fixture, live),
    mac: mac(),
  };
}
export const request = { key: 'key', file: 'file', predecessor: null };
export const code = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (error instanceof Refusal) return error.code;
    throw error;
  }
  return 'admitted';
};

export function installPortalEnvironment() {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', vectorKey);
    live.mockResolvedValue({ tenantId: tenant, tenantActive: true, sessionActive: true });
  });
  afterEach(() => vi.unstubAllEnvs());
}
