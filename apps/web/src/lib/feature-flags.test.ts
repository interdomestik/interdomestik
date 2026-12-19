import { describe, expect, it } from 'vitest';

describe('retired live-login cutover flag', () => {
  it('is no longer exported: the alias redirect does not depend on a flag', async () => {
    const flags: Record<string, unknown> = await import('./feature-flags');

    expect(flags).not.toHaveProperty('isIdaLiveLoginCutoverEnabled');
    // The host-tenant staff tolerance retry went with the tenant hosts.
    expect(flags).not.toHaveProperty('isStaffAuthTolerantTenant');
  });
});
