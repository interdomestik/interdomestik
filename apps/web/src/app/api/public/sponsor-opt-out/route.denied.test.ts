import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { optOutTokenHash } from '@interdomestik/domain-membership-billing/sponsors/roster-crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

// The real route and opt-out command; only the token lookup and the tenant transaction are replaced.
const mocks = vi.hoisted(() => ({ resolveToken: vi.fn(), withTenantAuthority: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@interdomestik/database', async load => ({
  ...(await load<typeof import('@interdomestik/database')>()),
  resolveSponsorOptOutTenant: mocks.resolveToken,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantAuthority,
}));

const known = 'a'.repeat(43);
const unknown = 'b'.repeat(43);
const submission = (token: string) =>
  new Request('http://localhost/api/public/sponsor-opt-out', {
    method: 'POST',
    // Supplied identity must not stand in for the token.
    body: JSON.stringify({ token, tenantId: 'tenant-1', role: 'admin' }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  const resolved = {
    tenantId: 'tenant-1',
    entryId: 'entry-1',
    authority: mintTestTenantAuthority('tenant-1'),
  };
  mocks.resolveToken.mockImplementation((hash: string) =>
    Promise.resolve(hash === optOutTokenHash(known) ? resolved : null)
  );
});

it('refuses an unknown token before any tenant work', async () => {
  const response = await POST(submission(unknown));
  // 400 for every refusal: the public response must not tell unknown tokens from malformed ones.
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ ok: false });
  expect(mocks.resolveToken).toHaveBeenCalledExactlyOnceWith(optOutTokenHash(unknown));
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
});

it('reaches the tenant work with a known token', async () => {
  mocks.withTenantAuthority.mockResolvedValueOnce(1);
  const response = await POST(submission(known));
  expect(response.status).toBe(200);
  expect(mocks.withTenantAuthority).toHaveBeenCalledOnce();
});
