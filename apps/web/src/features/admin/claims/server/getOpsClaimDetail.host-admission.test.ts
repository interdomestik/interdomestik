import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// The fixture registers module mocks, so it must be imported before the subject.
// tenant-front-door is intentionally not mocked: admission uses the real IDA classifier.
import {
  hoisted,
  mockSelectChains,
  readContexts,
  resetOpsClaimDetailMocks,
  visibleClaimSql,
} from './__tests__/getOpsClaimDetail.test-fixtures';
import { getOpsClaimDetail } from './getOpsClaimDetail';

const ENV_KEYS = [
  'NEUTRAL_DOOR_HOST',
  'NEXT_PUBLIC_APP_URL',
  'BETTER_AUTH_URL',
  'VERCEL_URL',
  'VERCEL',
  'VERCEL_ENV',
] as const;
const originalHostEnv = new Map<string, string | undefined>();

/** Loads the claim with the signed-in user's own session authority. */
function loadClaim() {
  return getOpsClaimDetail('claim-1');
}

function requestFrom(host: string, forwardedHost?: string): void {
  const entries: Array<[string, string]> = [['host', host]];
  if (forwardedHost) entries.push(['x-forwarded-host', forwardedHost]);
  hoisted.headersFn.mockResolvedValueOnce(new Headers(entries));
}

function signInAs(user: { role: string; branchId?: string }): void {
  hoisted.getSession.mockResolvedValueOnce({
    user: { id: `${user.role}-1`, tenantId: 'tenant_ks', ...user },
  });
}

function expectDeniedBeforeSql(result: unknown): void {
  expect(result).toEqual({ kind: 'not_found' });
  expect(hoisted.visibleClaimFrom).not.toHaveBeenCalled();
  expect(hoisted.withTenantContext).not.toHaveBeenCalled();
}

function expectAccessThenHomeTenantReads(): void {
  expect(readContexts().map(context => context.tenantId)).toEqual(['tenant_ks', 'tenant_home']);
  expect(visibleClaimSql().params).toContain('tenant_ks');
}

describe('getOpsClaimDetail host admission', () => {
  beforeEach(() => {
    resetOpsClaimDetailMocks();
    for (const key of ENV_KEYS) {
      originalHostEnv.set(key, process.env[key]);
      Reflect.deleteProperty(process.env, key);
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = originalHostEnv.get(key);
      if (value === undefined) Reflect.deleteProperty(process.env, key);
      else process.env[key] = value;
    }
    originalHostEnv.clear();
  });

  it.each(['interdomestik.localhost:3000', 'INTERDOMESTIK.127.0.0.1.NIP.IO:3000'])(
    'admits the local door %s under the session access tenant',
    async host => {
      requestFrom(host);
      mockSelectChains();

      const result = await loadClaim();

      expect(result.kind).toBe('ok');
      expectAccessThenHomeTenantReads();
    }
  );

  it('admits only the apex door on a production deployment', async () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    requestFrom('interdomestik.com');
    mockSelectChains();

    const result = await loadClaim();

    expect(result.kind).toBe('ok');
    expectAccessThenHomeTenantReads();
  });

  it.each([
    'www.interdomestik.com',
    'ida.interdomestik.com',
    'interdomestik-web.vercel.app',
    'interdomestik-preview-123.vercel.app',
    'staging.interdomestik.com',
  ])('denies %s before SQL on a production deployment, whatever is configured', async host => {
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    process.env.VERCEL_URL = 'interdomestik-preview-123.vercel.app';
    process.env.NEUTRAL_DOOR_HOST = host;
    process.env.NEXT_PUBLIC_APP_URL = `https://${host}`;
    process.env.BETTER_AUTH_URL = `https://${host}`;
    requestFrom(host);

    expectDeniedBeforeSql(await loadClaim());
  });

  it.each(['ida.localhost:3000', 'ida.127.0.0.1.nip.io:3000', 'staging.interdomestik.com'])(
    'denies the retired or foreign host %s before SQL on a local runtime',
    async host => {
      requestFrom(host);

      expectDeniedBeforeSql(await loadClaim());
    }
  );

  it('denies an unknown host before SQL even when NEUTRAL_DOOR_HOST is configured', async () => {
    process.env.NEUTRAL_DOOR_HOST = 'interdomestik.localhost:3000';
    requestFrom('attacker.invalid');

    expectDeniedBeforeSql(await loadClaim());
  });

  it.each(['example.test', 'ida.attacker.invalid', 'interdomestik.localhost.attacker.invalid'])(
    'denies the unknown plain, prefix, or suffix host %s before SQL',
    async host => {
      process.env.NEUTRAL_DOOR_HOST = 'interdomestik.localhost:3000';
      process.env.VERCEL_URL = 'interdomestik-preview-123.vercel.app';
      requestFrom(host);

      expectDeniedBeforeSql(await loadClaim());
    }
  );

  it('keeps forwarded-host priority over an door host header', async () => {
    requestFrom('interdomestik.localhost:3000', 'attacker.invalid');

    expectDeniedBeforeSql(await loadClaim());
  });

  it('denies a former tenant host even when configured as the door', async () => {
    process.env.NEUTRAL_DOOR_HOST = 'mk.localhost';
    requestFrom('mk.localhost:3000');

    expectDeniedBeforeSql(await loadClaim());
  });

  it('denies a former tenant host even when it is the VERCEL_URL', async () => {
    process.env.VERCEL_URL = 'mk.localhost';
    requestFrom('mk.localhost:3000');

    expectDeniedBeforeSql(await loadClaim());
  });

  it('fails closed in SQL for a foreign claim on a door host', async () => {
    requestFrom('interdomestik.localhost:3000');
    hoisted.visibleClaimFrom.mockResolvedValueOnce([]);

    const result = await loadClaim();

    expect(result).toEqual({ kind: 'not_found' });
    expect(hoisted.withTenantContext).toHaveBeenCalledTimes(1);
    expect(visibleClaimSql().params).toContain('tenant_ks');
    expect(hoisted.dbSelect).toHaveBeenCalledTimes(1);
    expect(hoisted.searchAssignableStaff).not.toHaveBeenCalled();
  });

  it('scopes branch managers to their own branch on a door host', async () => {
    requestFrom('interdomestik.localhost:3000');
    signInAs({ role: 'branch_manager', branchId: 'branch-1' });
    const { docsUnion } = mockSelectChains();
    docsUnion.mockResolvedValueOnce([{ count: 0 }, { count: 0 }]);

    const result = await loadClaim();

    expect(result.kind).toBe('ok');
    expect(visibleClaimSql().params).toContain('branch-1');
  });

  it('denies another branch in SQL on a door host', async () => {
    requestFrom('interdomestik.localhost:3000');
    signInAs({ role: 'branch_manager', branchId: 'branch-2' });
    hoisted.visibleClaimFrom.mockResolvedValueOnce([]);

    const result = await loadClaim();

    expect(result).toEqual({ kind: 'not_found' });
    expect(hoisted.withTenantContext).toHaveBeenCalledTimes(1);
    expect(visibleClaimSql().params).toContain('branch-2');
  });

  it('denies a branch manager without a branch before SQL on a door host', async () => {
    requestFrom('interdomestik.localhost:3000');
    signInAs({ role: 'branch_manager' });

    expectDeniedBeforeSql(await loadClaim());
  });

  it.each(['member', 'staff', 'agent'])(
    'denies the %s role before SQL on a door host',
    async role => {
      requestFrom('interdomestik.localhost:3000');
      signInAs({ role });

      expectDeniedBeforeSql(await loadClaim());
    }
  );

  it('denies anonymous requests before SQL on a door host', async () => {
    requestFrom('interdomestik.localhost:3000');
    hoisted.getSession.mockResolvedValueOnce(null);

    expectDeniedBeforeSql(await loadClaim());
  });

  it.each<[string, string]>([
    ['evil.example', 'interdomestik.localhost:3000'],
    ['interdomestik-web.vercel.app', 'interdomestik.localhost:3000'],
    ['interdomestik.localhost:3000', 'interdomestik.localhost:3000, evil.example'],
    ['interdomestik.localhost:3000, evil.example', 'interdomestik.localhost:3000'],
  ])('denies Host %s with X-Forwarded-Host %s before SQL (review round 1)', async (host, xfh) => {
    requestFrom(host, xfh);

    expectDeniedBeforeSql(await loadClaim());
  });
});
