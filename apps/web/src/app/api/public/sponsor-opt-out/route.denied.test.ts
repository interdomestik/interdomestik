import { resolveSponsorOptOutTenant } from '@interdomestik/database';
import { optOutTokenHash } from '@interdomestik/domain-membership-billing/sponsors/roster-crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

// The real route, opt-out command and token resolver; only the admin lookup and the tenant transaction
// are replaced. No row for the token's hash is what an unknown token looks like.
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), withTenantAuthority: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@interdomestik/database/db', async load => {
  const query = { from: () => query, where: () => query, limit: mocks.lookup };
  const actual = await load<typeof import('@interdomestik/database/db')>();
  return { ...actual, dbAdmin: { select: () => query } };
});
vi.mock('@interdomestik/database', async load => {
  const actual = await load<typeof import('@interdomestik/database')>();
  return {
    ...actual,
    resolveSponsorOptOutTenant: vi.fn(actual.resolveSponsorOptOutTenant),
  };
});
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
  mocks.lookup.mockResolvedValue([]);
});

it('refuses an unknown token before any tenant work', async () => {
  const response = await POST(submission(unknown));
  // 400 for every refusal: the public response must not tell unknown tokens from malformed ones.
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ ok: false });
  expect(resolveSponsorOptOutTenant).toHaveBeenCalledExactlyOnceWith(optOutTokenHash(unknown));
  expect(mocks.lookup).toHaveBeenCalledOnce();
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
});

it('reaches the tenant work with a known token', async () => {
  mocks.lookup.mockResolvedValue([{ tenantId: 'tenant-1', entryId: 'entry-1' }]);
  mocks.withTenantAuthority.mockResolvedValueOnce(1);
  const response = await POST(submission(known));
  expect(response.status).toBe(200);
  expect(mocks.withTenantAuthority).toHaveBeenCalledOnce();
});
