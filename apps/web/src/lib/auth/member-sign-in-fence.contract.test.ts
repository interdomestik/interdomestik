// PG17.12, isolated pilot lane. Mount the application handlers and the production Drizzle adapter.
import { sql } from '@interdomestik/database';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/auth/[...all]/route';
import { GET as preferences } from '@/app/api/settings/notifications/route';
import {
  signIn,
  verify,
  reset,
  outcome,
  assertAdapterWritesDenied,
  assertValidationBeforeDenial,
  assertSessionRace,
  assertReaderOutage,
  assertOtpRedeemDenied,
} from './member-sign-in-fence.contract-test-support';
import {
  cleanupContractRows,
  cookieHeaderFrom,
  sqlClient,
  uniqueEmail,
} from './better-auth-email-otp.contract-test-support';
import { requireMatchingLocalContractDatabase } from './pilot-contract-database.test-support';
import {
  challenges,
  doorOrigin,
  doorRequest,
  insertDoorAccount,
  readDoorAccount,
  replacementPassword,
  sendRequest,
} from './pilot-identity.contract-test-support';

// Keep the live lock timeout on the same application connection for the outage test.
vi.hoisted(() => {
  if (process.env.REQUIRE_PILOT_IDENTITY_CONTRACT === '1') vi.stubEnv('DB_MAX_CONNECTIONS', '1');
});

const mail = vi.hoisted(() => ({
  after: [] as Array<() => unknown>,
  otp: vi.fn<(email: string, code: string) => Promise<{ success: boolean }>>(),
  reset: vi.fn<(email: string, url: string) => Promise<void>>(),
}));
vi.mock('./config', () => ({
  authConfig: {
    baseURL: 'http://ida.localhost:3000',
    secret: 'isolated-sign-in-fence-contract-only',
    rateLimit: { enabled: false },
  },
}));
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => mail.after.push(fn),
}));
vi.mock('@/lib/email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendSignInOtpEmail: mail.otp,
  sendPasswordResetEmail: mail.reset,
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: () => Promise.resolve(null) }));
vi.mock('@/lib/rate-limit-otp', () => ({ enforceOtpRateLimits: () => Promise.resolve(null) }));
// Keep the independent legal gate satisfied without writing irreversible acceptance records.
vi.mock('@interdomestik/domain-privacy/acceptance', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-privacy/acceptance')>()),
  readOwnAcceptanceState: () => Promise.resolve({ accepted: true }),
}));

const ids: string[] = [];
async function member(tenant = 'tenant_ks') {
  const email = uniqueEmail('fence');
  const id = await insertDoorAccount(email, { tenant, verified: true });
  ids.push(id);
  return { id, email };
}

async function close(id: string) {
  await sqlClient`insert into member_sign_in_fences (user_id) values (${id})`;
}

async function deliver() {
  for (const task of mail.after.splice(0)) await task();
}

describe.runIf(process.env.REQUIRE_PILOT_IDENTITY_CONTRACT === '1')('member sign-in fence', () => {
  beforeAll(async () => {
    await requireMatchingLocalContractDatabase(
      sqlClient,
      process.env.BETTER_AUTH_CONTRACT_DATABASE_URL
    );
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', 'tenant_ks');
    mail.otp.mockResolvedValue({ success: true });
  });
  afterEach(async () => {
    for (const id of ids.splice(0)) {
      await sqlClient`delete from member_sign_in_fences where user_id = ${id}`;
      await sqlClient`delete from verification where value = ${id}
        or (identifier like 'ida-reset-mailbox:%' and value like ${'%' + id + '%'})`;
    }
    await cleanupContractRows();
    mail.after.length = 0;
    vi.clearAllMocks();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await sqlClient.end();
  });

  it('denies a valid password and signed session on the mounted member API after closure', async () => {
    const { id, email } = await member();
    const login = await signIn(email);
    expect(login.status).toBe(200);
    const headers = { cookie: cookieHeaderFrom(login) };
    const read = () =>
      preferences(new Request(doorOrigin + '/api/settings/notifications', { headers }));
    expect((await read()).status).toBe(200);
    await close(id);
    const before = await readDoorAccount(id);
    expect(await outcome(await signIn(email))).toEqual(
      await outcome(await signIn(uniqueEmail('free')))
    );
    const session = await GET(new Request(doorOrigin + '/api/auth/get-session', { headers }));
    expect(await session.json()).toBeNull();
    expect((await read()).status).toBe(401);
    expect(await readDoorAccount(id)).toEqual(before);
  });

  it('refuses cross-tenant credentials without exposing the account or fence', async () => {
    const { id, email } = await member('tenant_mk');
    const free = uniqueEmail('unknown');
    const missing = await outcome(await signIn(free, 'tenant_ks'));
    expect(missing.status).toBe(401);
    expect(await outcome(await signIn(email, 'tenant_ks'))).toEqual(missing);
    await close(id);
    expect(await outcome(await signIn(email, 'tenant_ks'))).toEqual(missing);
    expect(await outcome(await POST(sendRequest(email)))).toEqual(
      await outcome(await POST(sendRequest(free)))
    );
    expect(await outcome(await reset(email))).toEqual(await outcome(await reset(free)));
    await deliver();
    expect(mail.reset).not.toHaveBeenCalled();
    expect(mail.otp).not.toHaveBeenCalled();
  });

  it('sends and redeems ordinary OTPs but leaves a closed challenge untouched', async () => {
    const { id, email } = await member();
    const issue = async () => {
      expect((await POST(sendRequest(email))).status).toBe(200);
      await deliver();
      return mail.otp.mock.calls.at(-1)![1];
    };
    expect((await verify(email, await issue())).status).toBe(200);
    const code = await issue();
    expect(mail.otp).toHaveBeenCalledTimes(2);
    await close(id);
    const before = await challenges(email);
    expect(before).toHaveLength(1);
    expect(await outcome(await POST(sendRequest(email)))).toEqual({
      status: 200,
      body: { success: true },
    });
    await deliver();
    expect(mail.otp).toHaveBeenCalledTimes(2);
    expect((await outcome(await verify(email, code))).status).toBe(400);
    expect(await challenges(email)).toEqual(before);
  });

  it.each([
    ['check-verification-otp', 'sign-in'],
    ['verify-email', 'email-verification'],
    ['reset-password', 'forget-password'],
  ] as const)('preserves a valid challenge on fenced email-otp/%s', async (path, type) => {
    const target = await member();
    const control = await member();
    await assertOtpRedeemDenied(path, type, target, control, close);
  });

  it('validates password sign-in and OTP reset before a cross-tenant denial', async () => {
    await assertValidationBeforeDenial(await member('tenant_mk'), close);
  });

  it('refuses recovery and both token transports after promotion, with an ordinary reset control', async () => {
    const { id, email } = await member();
    const issue = async () => {
      expect((await reset(email)).status).toBe(200);
      await deliver();
      return new URL(mail.reset.mock.calls.at(-1)![1]).pathname.split('/').at(-1)!;
    };
    const newPassword = replacementPassword;
    const first = await issue();
    expect((await POST(doorRequest('reset-password', { token: first, newPassword }))).status).toBe(
      200
    );
    const token = await issue();
    expect(mail.reset).toHaveBeenCalledTimes(2);
    await close(id);
    await sqlClient`update "user" set role = 'staff' where id = ${id}`;
    const before = await readDoorAccount(id);
    expect(await outcome(await reset(email))).toEqual(
      await outcome(await reset(uniqueEmail('absent')))
    );
    for (const path of ['email-otp/request-password-reset', 'forget-password/email-otp']) {
      expect((await POST(doorRequest(path, { email }))).status).toBe(200);
    }
    await deliver();
    expect(mail.reset).toHaveBeenCalledTimes(2);
    expect(await challenges(email)).toHaveLength(0);
    const body = { newPassword: 'Different-After-Closure3!' };
    for (const req of [
      doorRequest('reset-password', { ...body, token }),
      doorRequest('reset-password?token=' + token, body),
    ]) {
      expect(await outcome(await POST(req))).toMatchObject({
        status: 400,
        body: { code: 'INVALID_TOKEN' },
      });
    }
    expect(await sqlClient`select id from verification where value = ${id}`).toHaveLength(1);
    expect(await readDoorAccount(id)).toEqual(before);
  });

  it('rejects a concurrent session insert when the fence commits first', async () => {
    const { id } = await member();
    await assertSessionRace(id, async tx => {
      await tx`insert into member_sign_in_fences (user_id) values (${id})`;
    });
  }, 20000);

  it('fails closed during a live fence reader outage and recovers after unlock', async () => {
    await assertReaderOutage(await member(), async check => {
      await sqlClient.begin(async tx => {
        await tx`set local lock_timeout = '3s'`;
        await tx`lock table public.member_sign_in_fences in access exclusive mode`;
        await check();
      });
    });
    await deliver();
    expect(mail.reset).not.toHaveBeenCalled();
    expect(mail.otp).not.toHaveBeenCalled();
  }, 20000);

  it('blocks actual adapter DML on both sides of reassignment and mailbox edits', async () => {
    const target = await member();
    const ordinary = await member();
    await close(target.id);
    await assertAdapterWritesDenied(target, ordinary);
  });

  it('keeps a credentialless profile closed despite injected identity and role hints', async () => {
    const { id, email } = await member();
    await sqlClient`delete from account where "userId" = ${id}`;
    await sqlClient`delete from session where "userId" = ${id}`;
    await close(id);
    const before = await readDoorAccount(id);
    const request = doorRequest('request-password-reset', {
      email,
      userId: randomUUID(),
      tenantId: 'tenant_mk',
      role: 'staff',
    });
    expect((await POST(request)).status).toBe(200);
    expect((await POST(sendRequest(email))).status).toBe(200);
    await deliver();
    expect(mail.reset).not.toHaveBeenCalled();
    expect(mail.otp).not.toHaveBeenCalled();
    expect(await challenges(email)).toHaveLength(0);
    expect(await readDoorAccount(id)).toEqual(before);
  });

  it('denies the restricted role even for its own ID and tenant', async () => {
    const { id } = await member();
    await close(id);
    const before = await readDoorAccount(id);
    const authority = mintTestTenantAuthority('tenant_ks', { userId: id, role: 'member' });
    for (const statement of [
      sql`select * from member_sign_in_fences`,
      sql`insert into member_sign_in_fences values (${randomUUID()})`,
      sql`delete from member_sign_in_fences where user_id = ${id}`,
      sql`update member_sign_in_fences set user_id = ${id}`,
      sql`select public.member_sign_in_closed(${id})`,
      sql`update account set password = 'changed' where "userId" = ${id}`,
      sql`update session set "expiresAt" = now() where "userId" = ${id}`,
      sql`update "user" set "emailVerified" = false where id = ${id}`,
      sql`insert into account (id, "userId", "accountId", "providerId", "createdAt", "updatedAt")
        values (${randomUUID()}, ${id}, ${randomUUID()}, 'github', now(), now())`,
      sql`insert into session (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
        values (${randomUUID()}, ${id}, ${randomUUID()}, now() + interval '1 day', now(), now())`,
    ]) {
      await expect(
        withTenantAuthority(authority, tx => tx.execute(statement))
      ).rejects.toMatchObject({
        cause: { code: '42501' },
      });
    }
    expect(await readDoorAccount(id)).toEqual(before);
  });
});
