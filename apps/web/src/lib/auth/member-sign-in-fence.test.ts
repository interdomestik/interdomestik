import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cookieOf, localAuth, ORIGIN, post as localPost } from './better-auth-sqlite.test-support';
import { memberFencePlugin } from './member-sign-in-fence';
import * as fenceReader from './member-sign-in-fence-reader';

const execute = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/database/db', () => ({ dbAdmin: { execute } }));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('@/lib/tenant/public-admission-tenant', () => ({
  resolvePublicAdmissionTenant: () => 'tenant_ks',
}));
vi.mock('@/lib/tenant/public-intake-admission', () => ({
  isPublicIntakeOpenForTenant: () => Promise.resolve(true),
}));

const origin = 'http://localhost:3000';
const email = 'member@example.com';
const password = 'Synthetic-Fixture-Password1!';

function fixture() {
  const send = vi.fn(async () => {});
  const database = memoryAdapter({ user: [], account: [], session: [], verification: [] });
  const auth = betterAuth({
    baseURL: origin,
    secret: 'offline-fence-test-only-local-secret',
    database,
    socialProviders: { github: { clientId: 'fixture', clientSecret: 'offline-only' } },
    logger: { disabled: true },
    emailAndPassword: { enabled: true, sendResetPassword: send },
    plugins: [memberFencePlugin(), emailOTP({ sendVerificationOTP: send })],
    rateLimit: { enabled: false },
  });
  function post(path: string, body: Record<string, unknown>) {
    return auth.handler(
      new Request(origin + '/api/auth/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify(body),
      })
    );
  }
  return { auth, send, post };
}

describe('member fence at the Better Auth boundary', () => {
  beforeEach(() => {
    execute.mockReset().mockResolvedValue([{ closed: false }]);
  });

  it('keeps stale cookies out and preserves the missing-account password and reset responses', async () => {
    const { post, auth, send } = fixture();
    const created = await post('sign-up/email', { email, password, name: 'Fixture' });
    expect(created.status).toBe(200);
    const headers = new Headers({ cookie: created.headers.getSetCookie()[0]!.split(';')[0]! });
    expect((await auth.api.getSession({ headers }))?.user.email).toBe(email);
    const missing = await post('request-password-reset', { email: 'missing@example.com' });
    execute.mockResolvedValue([{ closed: true }]);
    expect(await auth.api.getSession({ headers })).toBeNull();
    const denied = await post('sign-in/email', { email, password });
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Invalid email or password',
    });
    const reset = await post('request-password-reset', { email });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual(await missing.json());
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    'email-otp/send-verification-otp',
    'email-otp/request-password-reset',
    'forget-password/email-otp',
  ])('stops %s before creating a challenge even with signup open', async path => {
    const { post, send } = fixture();
    execute.mockResolvedValue([{ closed: true }]);
    const response = await post(path, { email, type: 'sign-in' });
    expect(await response.json()).toEqual({ success: true });
    expect(execute).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    { session: { cookieCache: { enabled: true } } },
    {
      secondaryStorage: {
        get: () => Promise.resolve(null),
        getAndDelete: () => Promise.resolve(null),
        increment: () => Promise.resolve(1),
        set: () => Promise.resolve(),
        delete: () => Promise.resolve(),
      },
    },
  ])('refuses a cached session configuration at plugin init (%#)', async options => {
    const auth = betterAuth({
      baseURL: origin,
      secret: 'offline-fence-test-only-local-secret',
      database: memoryAdapter({ user: [], account: [], session: [], verification: [] }),
      logger: { disabled: true },
      plugins: [memberFencePlugin()],
      ...options,
    });
    await expect(auth.$context).rejects.toThrow(/live session/);
  });

  it('fences the context adapter and the rebuilt internal adapter', async () => {
    const { post, auth } = fixture();
    const created = await post('sign-up/email', { email, password, name: 'Fixture' });
    const { user } = await created.json();
    const context = await auth.$context;
    const where = [{ field: 'id', value: user.id }];
    expect(await context.adapter.findOne({ model: 'user', where })).not.toBeNull();
    expect(await context.internalAdapter.findUserById(user.id)).not.toBeNull();
    execute.mockResolvedValue([{ closed: true }]);
    expect(await context.adapter.findOne({ model: 'user', where })).toBeNull();
    expect(await context.internalAdapter.findUserById(user.id)).toBeNull();
    expect(await context.internalAdapter.findUserByEmail(email)).toBeNull();
  });

  it('refuses a missing fence result', async () => {
    const { post } = fixture();
    await post('sign-up/email', { email, password, name: 'Fixture' });
    execute.mockResolvedValue([]);
    expect((await post('sign-in/email', { email, password })).status).toBe(401);
  });

  it.each([
    ['short', 'PASSWORD_TOO_SHORT'],
    ['x'.repeat(129), 'PASSWORD_TOO_LONG'],
    [null, 'VALIDATION_ERROR'],
  ])('validates the OTP reset password before fence lookup (%s)', async (candidate, code) => {
    const { post } = fixture();
    const reset = async (address: string) => {
      const response = await post('email-otp/reset-password', {
        email: address,
        otp: '123456',
        password: candidate,
      });
      expect(response.headers.has('set-cookie')).toBe(false);
      return { status: response.status, body: await response.json() };
    };
    const free = await reset('unused@example.com');
    expect(free).toMatchObject({ status: 400, body: { code } });
    execute.mockResolvedValue([{ closed: true }]);
    expect(await reset(email)).toEqual(free);
    expect(execute).not.toHaveBeenCalled();
  });

  it('keeps password and recovery responses neutral on reader failure', async () => {
    const { auth, post, send } = fixture();
    const created = await post('sign-up/email', { email, password, name: 'Fixture' });
    const cookie = created.headers.getSetCookie()[0]!.split(';')[0]!;
    const headers = new Headers({ cookie });
    expect((await auth.api.getSession({ headers }))?.user.email).toBe(email);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    execute.mockRejectedValue(new Error('reader unavailable'));
    for (const path of ['sign-in/email', 'request-password-reset']) {
      const missing = await post(path, { email: 'unused@example.com', password });
      const response = await post(path, { email, password });
      expect(response.status).toBe(path === 'sign-in/email' ? 401 : 200);
      expect(response.status).toBe(missing.status);
      expect(await response.json()).toEqual(await missing.json());
      expect(response.headers.has('set-cookie')).toBe(false);
    }
    expect(send).not.toHaveBeenCalled();
    expect(await auth.api.getSession({ headers })).toBeNull();
    expect(error).toHaveBeenCalledWith('[auth] member fence unavailable');
    error.mockRestore();
  });

  it.each([
    ['check-verification-otp', 'sign-in'],
    ['verify-email', 'email-verification'],
    ['reset-password', 'forget-password'],
  ] as const)('blocks valid email-otp/%s without consuming the challenge', async (path, type) => {
    const { auth, post } = fixture();
    expect((await post('sign-up/email', { email, password, name: 'Fixture' })).status).toBe(200);
    const otp = await auth.api.createVerificationOTP({ body: { email, type } });
    const redeem = async (address: string) => {
      const response = await post('email-otp/' + path, { email: address, otp, type, password });
      expect(response.headers.has('set-cookie')).toBe(false);
      return { status: response.status, body: await response.json() };
    };
    const free = await redeem('unused@example.com');
    expect(free).toMatchObject({ status: 400, body: { code: 'INVALID_OTP' } });
    execute.mockResolvedValue([{ closed: true }]);
    expect(await redeem(email)).toEqual(free);
    execute.mockResolvedValue([{ closed: false }]);
    expect((await redeem(email)).status).toBe(200);
  });

  it.each(['session', 'user'])('fences transaction reads of a real sign-up %s', async model => {
    const { post, auth } = fixture();
    const created = await post('sign-up/email', { email, password, name: 'Fixture' });
    const body = await created.json();
    expect(created.status).toBe(200);
    const { adapter } = await auth.$context;
    const read = () =>
      adapter.transaction(tx =>
        tx.findOne({
          model,
          where: [{ field: model === 'session' ? 'userId' : 'id', value: body.user.id }],
        })
      );
    expect(await read()).toBeTruthy();
    execute.mockResolvedValue([{ closed: true }]);
    expect(await read()).toBeNull();
  });

  it.each([
    ['memory', 'closure'],
    ['drizzle-sqlite', 'closure'],
    ['memory', 'missing result'],
    ['drizzle-sqlite', 'missing result'],
    ['memory', 'reader failure'],
    ['drizzle-sqlite', 'reader failure'],
  ] as const)(
    'refuses a linked GitHub callback on %s after %s before issuing a session',
    async (store, reason) => {
      const { auth, sqlite } = localAuth({ store });
      onTestFinished(() => sqlite?.close());
      const context = await auth.$context;
      const github = context.socialProviders.find(provider => provider.id === 'github')!;
      vi.spyOn(github, 'validateAuthorizationCode').mockResolvedValue({ accessToken: 'fixture' });
      const profile = vi.spyOn(github, 'getUserInfo').mockResolvedValue({
        user: { email, emailVerified: true, name: 'Fixture' },
        data: { id: '42' },
      });
      const callback = async () => {
        const start = await localPost(auth, '/sign-in/social', {
          provider: 'github',
          callbackURL: '/done',
          additionalData: { onboarding: { tenant: 'tenant_ks', mode: 'deferred' } },
        });
        const state = new URL((await start.json()).url).searchParams.get('state')!;
        return auth.handler(
          new Request(
            ORIGIN + '/api/auth/callback/github?' + new URLSearchParams({ state, code: 'fixture' }),
            { headers: { host: new URL(ORIGIN).host, cookie: cookieOf(start) } }
          )
        );
      };
      const first = await callback();
      expect(first.headers.get('set-cookie')).toContain('session_token');
      const sessions = () => context.adapter.count({ model: 'session' });
      expect(await sessions()).toBe(1);
      execute.mockClear();
      if (reason === 'closure') execute.mockResolvedValue([{ closed: true }]);
      else if (reason === 'missing result') execute.mockResolvedValue([]);
      else execute.mockRejectedValue(new Error('reader unavailable'));
      const denied = await callback();
      expect(profile).toHaveBeenCalledTimes(2);
      expect(denied.status).toBe(302);
      expect(denied.headers.get('location')).toContain('error=');
      expect(denied.headers.get('set-cookie') ?? '').not.toContain('session_token');
      expect(await sessions()).toBe(1);
      expect(execute).toHaveBeenCalledOnce();
    }
  );

  it('checks both linked owners and preserves Better Auth duplicate detection', async () => {
    const { auth } = fixture();
    const { internalAdapter } = await auth.$context;
    const key = { providerId: 'github', accountId: '42' };
    const owners: string[] = [];
    for (const name of ['first', 'second']) {
      const { user } = await internalAdapter.createOAuthUser(
        { name, email: name + '@example.test', emailVerified: true },
        key
      );
      owners.push(user.id);
    }
    const read = vi.spyOn(fenceReader, 'memberSignInClosed');
    onTestFinished(() => read.mockRestore());
    const lookup = () => internalAdapter.findAccountOwnerByKey(key);
    await expect(lookup()).rejects.toThrow(/Multiple accounts match/);
    expect(read).toHaveBeenCalledTimes(2);
    for (const id of owners) expect(read).toHaveBeenCalledWith(id);
    execute.mockResolvedValueOnce([{ closed: false }]).mockResolvedValueOnce([{ closed: true }]);
    await expect(lookup()).rejects.toThrow('Identity unavailable');
  });
});
