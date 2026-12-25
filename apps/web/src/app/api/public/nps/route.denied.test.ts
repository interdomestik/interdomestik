import { beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

// The real route, core and token resolver; only the admin lookup and the tenant transaction are
// replaced. No row for the token is what an unknown token looks like.
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), withTenantAuthority: vi.fn() }));
vi.mock('@interdomestik/database/db', async load => {
  const query = { from: () => query, where: () => query, limit: mocks.lookup };
  const actual = await load<typeof import('@interdomestik/database/db')>();
  return { ...actual, dbAdmin: { select: () => query } };
});
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantAuthority,
}));

const known = 'known-token-12345';
const unknown = 'unknown-token-12345';
const url = 'http://localhost:3000/api/public/nps';
const submission = (token: string) =>
  new Request(url, {
    method: 'POST',
    // Supplied identity must not stand in for the token.
    body: JSON.stringify({ token, score: 7, tenantId: 'tenant-1', role: 'admin' }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lookup.mockResolvedValue([]);
});

it('refuses a submission with an unknown token before any tenant work', async () => {
  const response = await POST(submission(unknown));
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Invalid token' });
  expect(mocks.lookup).toHaveBeenCalledOnce();
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
});

it('refuses a status read with an unknown token before any tenant work', async () => {
  const response = await GET(new Request(`${url}?token=${unknown}`));
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Invalid token' });
  expect(mocks.lookup).toHaveBeenCalledOnce();
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
});

it('reaches the tenant work of both methods with a known token', async () => {
  mocks.lookup.mockResolvedValue([{ tenantId: 'tenant-1' }]);
  mocks.withTenantAuthority.mockResolvedValueOnce({ status: 200, body: { success: true } });
  expect((await POST(submission(known))).status).toBe(200);
  mocks.withTenantAuthority.mockResolvedValueOnce([{ expiresAt: null, usedAt: null }]);
  expect((await GET(new Request(`${url}?token=${known}`))).status).toBe(200);
  expect(mocks.withTenantAuthority).toHaveBeenCalledTimes(2);
});
