import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

// The real route and core; only the token lookup and the tenant transaction are replaced.
const mocks = vi.hoisted(() => ({ resolveToken: vi.fn(), withTenantAuthority: vi.fn() }));
vi.mock('@interdomestik/database', () => ({ resolveNpsSurveyTokenTenant: mocks.resolveToken }));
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
  const resolved = { tenantId: 'tenant-1', authority: mintTestTenantAuthority('tenant-1') };
  mocks.resolveToken.mockImplementation((token: string) =>
    Promise.resolve(token === known ? resolved : null)
  );
});

it('refuses a submission with an unknown token before any tenant work', async () => {
  const response = await POST(submission(unknown));
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Invalid token' });
  expect(mocks.resolveToken).toHaveBeenCalledExactlyOnceWith(unknown);
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
});

it('refuses a status read with an unknown token before any tenant work', async () => {
  const response = await GET(new Request(`${url}?token=${unknown}`));
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Invalid token' });
  expect(mocks.resolveToken).toHaveBeenCalledExactlyOnceWith(unknown);
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
});

it('reaches the tenant work of both methods with a known token', async () => {
  mocks.withTenantAuthority.mockResolvedValueOnce({ status: 200, body: { success: true } });
  expect((await POST(submission(known))).status).toBe(200);
  mocks.withTenantAuthority.mockResolvedValueOnce([{ expiresAt: null, usedAt: null }]);
  expect((await GET(new Request(`${url}?token=${known}`))).status).toBe(200);
  expect(mocks.withTenantAuthority).toHaveBeenCalledTimes(2);
});
