import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { authRequestAuthority } from './auth-request-authority';
import { withCodeLoginApi } from './code-login-api';

const baseUrl = 'http://localhost:3000';
const email = 'synthetic-code-proof@example.invalid';
const otp = '000001';
const purpose = { email, type: 'sign-in' } as const;
const invalid = { code: 'INVALID_OTP', message: 'Invalid OTP' };

function fixture(users: Record<string, unknown>[] = []) {
  const tables = { account: [], session: [], user: users, verification: [] };
  const deliver = vi.fn(async () => {});
  const generate = vi.fn(() => otp);
  const provider = betterAuth({
    database: memoryAdapter(tables),
    baseURL: baseUrl,
    secret: 'local-synthetic-code-login-test-only-verified',
    rateLimit: { enabled: false },
    hooks: { before: authRequestAuthority },
    plugins: [
      emailOTP({ generateOTP: generate, sendVerificationOTP: deliver, storeOTP: 'hashed' }),
    ],
  });
  return { provider, api: withCodeLoginApi(provider.api), deliver, generate, tables };
}

function post(path: string, body: Record<string, unknown>) {
  return new Request(`${baseUrl}/api/auth${path}`, {
    method: 'POST',
    headers: { origin: baseUrl, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

afterEach(() => vi.unstubAllEnvs());

describe('supported Better Auth email-code entries', () => {
  it.each([undefined, 'closed'])('guards all five supported direct methods (%s)', async mode => {
    vi.stubEnv('IDENTITY_CODE_LOGIN', mode);
    const { api, provider, tables, deliver, generate } = fixture();

    expect(api.getSession).toBe(provider.api.getSession);
    expect(api.sendVerificationOTP.options).toBe(provider.api.sendVerificationOTP.options);
    expect(api.sendVerificationOTP.path).toBe(provider.api.sendVerificationOTP.path);

    expect(await api.sendVerificationOTP({ body: purpose })).toEqual({ success: true });
    const response = await api.sendVerificationOTP({ body: purpose, asResponse: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    const observed = await api.getVerificationOTP({ query: purpose, returnHeaders: true });
    expect(observed.response).toEqual({ otp: null });
    expect(observed.headers?.get('set-cookie')).toBeNull();

    await expect(api.createVerificationOTP({ body: purpose })).rejects.toMatchObject({
      body: invalid,
    });
    await expect(api.checkVerificationOTP({ body: { ...purpose, otp } })).rejects.toMatchObject({
      body: invalid,
    });
    await expect(api.signInEmailOTP({ body: { email, otp } })).rejects.toMatchObject({
      body: invalid,
    });
    const denied = await api.signInEmailOTP({ body: { email, otp }, asResponse: true });
    expect(denied.status).toBe(400);
    expect(await denied.json()).toEqual(invalid);
    expect(denied.headers.get('set-cookie')).toBeNull();

    expect(deliver).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(tables).toEqual({ account: [], session: [], user: [], verification: [] });
  });

  it('leaves a preissued real provider challenge untouched across closed routed and direct calls', async () => {
    const { api, provider, tables, deliver, generate } = fixture();
    vi.stubEnv('IDENTITY_CODE_LOGIN', 'open');
    expect(await api.createVerificationOTP({ body: purpose })).toBe(otp);
    expect(tables.verification).toHaveLength(1);
    const before = structuredClone(tables);

    vi.stubEnv('IDENTITY_CODE_LOGIN', 'closed');
    const send = await provider.handler(post('/email-otp/send-verification-otp', purpose));
    expect(send.status).toBe(200);
    expect(await send.json()).toEqual({ success: true });
    for (const path of ['/sign-in/email-otp', '/email-otp/check-verification-otp']) {
      const response = await provider.handler(post(path, { ...purpose, otp }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(invalid);
      expect(response.headers.get('set-cookie')).toBeNull();
    }
    await expect(api.checkVerificationOTP({ body: { ...purpose, otp } })).rejects.toMatchObject({
      body: invalid,
    });
    expect(await api.getVerificationOTP({ query: purpose })).toEqual({ otp: null });
    expect(tables).toEqual(before);
    expect(generate).toHaveBeenCalledOnce();
    expect(deliver).not.toHaveBeenCalled();
  });

  it('lets other approved OTP purposes and unrelated provider methods retain their behavior', async () => {
    const { api, tables, generate } = fixture([
      { id: 'synthetic-recovery-user', email, name: 'Recovery test', emailVerified: true },
    ]);
    const recovery = { email, type: 'forget-password' } as const;
    vi.stubEnv('IDENTITY_CODE_LOGIN', 'closed');
    expect(await api.createVerificationOTP({ body: recovery })).toBe(otp);
    expect(tables.verification).toHaveLength(1);
    expect(generate).toHaveBeenCalledOnce();
    await expect(api.checkVerificationOTP({ body: { ...purpose, otp } })).rejects.toMatchObject({
      body: invalid,
    });
    expect(await api.checkVerificationOTP({ body: { ...recovery, otp } })).toEqual({
      success: true,
    });
  });
});
