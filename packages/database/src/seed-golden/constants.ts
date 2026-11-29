import type { GoldenTenants, SeedGoldenStepName } from './types';

export const TENANTS: GoldenTenants = {
  MK: 'tenant_mk',
  KS: 'tenant_ks',
  PILOT: 'pilot-mk',
};

export const SEED_GOLDEN_STEP_ORDER: readonly SeedGoldenStepName[] = [
  'cleanup',
  'tenants',
  'branches',
  'users',
  'agent-assignments',
  'memberships',
  'agent-settings',
  'claims',
  'leads',
  'tracking-tokens',
  'member-counters',
] as const;
