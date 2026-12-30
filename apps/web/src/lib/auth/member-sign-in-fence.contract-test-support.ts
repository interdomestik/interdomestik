import { dbAdmin } from '@interdomestik/database/db';
import type { TransactionSql } from 'postgres';
import { expect, vi } from 'vitest';
import { GET, POST } from '@/app/api/auth/[...all]/route';
import { randomUUID } from 'node:crypto';
import { auth } from './index';
import {
  cookieHeaderFrom,
  sqlClient,
  uniqueEmail,
} from './better-auth-email-otp.contract-test-support';
import {
  challenges,
  doorOrigin,
  readDoorAccount,
  replacementPassword,
  doorRequest,
  sendRequest,
} from './pilot-identity.contract-test-support';

// The contract imports this module first. Vitest registers these mocks before loading the route.
const mail = vi.hoisted(() => ({
  after: [] as Array<() => unknown>,
  otp: vi.fn<(email: string, code: string) => Promise<{ success: boolean }>>(),
  reset: vi.fn<(email: string, url: string) => Promise<void>>(),
}));
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => mail.after.push(fn),
}));
vi.mock('./mail-delivery', () => ({
  boundOtpTask: (_binding: unknown, email: string, code: string) => async () => {
    await mail.otp(email, code);
    return 'sent';
  },
  sendBoundResetMail: async (account: { email: string }, _event: string, url: string) => {
    await mail.reset(account.email, url);
    return 'sent';
  },
}));
// Count a fallback as mail too, especially in the denial cases, with no real transport.
vi.mock('@interdomestik/domain-communications/email', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-communications/email')>()),
  sendSignInOtpEmail: mail.otp,
  sendPasswordResetEmail: async (email: string, url: string) => {
    await mail.reset(email, url);
    return { success: true };
  },
}));

export { mail };

export function signIn(email: string, tenant?: string) {
  const request = doorRequest('sign-in/email', { email, password: 'Synthetic-Fixture-Password1!' });
  if (tenant) request.headers.set('x-tenant-id', tenant);
  return POST(request);
}

export function verify(email: string, otp: string) {
  return POST(
    doorRequest('sign-in/email-otp', {
      email,
      otp,
      onboarding: { tenant: 'tenant_ks', mode: 'deferred' },
    })
  );
}

export function reset(email: string) {
  return POST(doorRequest('request-password-reset', { email, redirectTo: '/sq/reset-password' }));
}

export async function outcome(response: Response) {
  expect(response.headers.get('set-cookie')).toBeNull();
  return { status: response.status, body: await response.json() };
}

type Member = { id: string; email: string };

export async function assertAdapterWritesDenied(target: Member, ordinary: Member) {
  const { adapter } = await auth.$context;
  const create = (model: string, userId: string) =>
    adapter.create({
      model,
      data: {
        userId,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...(model === 'session'
          ? { token: randomUUID(), expiresAt: new Date(Date.now() + 60000) }
          : { providerId: 'credential', accountId: ordinary.email, password: 'synthetic' }),
      },
    });

  const reassign = (model: string, from: Member, to: Member) =>
    adapter.update({
      model,
      where: [{ field: 'userId', value: from.id }],
      update: { userId: to.id },
    });

  async function checkWrites(model: 'account' | 'session') {
    await create(model, ordinary.id);
    await expect(create(model, target.id)).rejects.toThrow();
    await expect(reassign(model, target, ordinary)).rejects.toThrow();
    await expect(reassign(model, ordinary, target)).rejects.toThrow();
  }

  await checkWrites('account');
  await checkWrites('session');
  await expect(
    adapter.update({
      model: 'user',
      where: [{ field: 'id', value: target.id }],
      update: { email: uniqueEmail('edited') },
    })
  ).rejects.toThrow();
  await expect(
    adapter.update({
      model: 'session',
      where: [{ field: 'userId', value: target.id }],
      update: { expiresAt: new Date(Date.now() + 60_000) },
    })
  ).rejects.toThrow();
}

export async function assertOtpRedeemDenied(
  path: string,
  type: 'sign-in' | 'email-verification' | 'forget-password',
  target: Member,
  control: Member,
  close: (id: string) => Promise<void>
) {
  const issue = (email: string) => auth.api.createVerificationOTP({ body: { email, type } });
  const redeem = (email: string, otp: string) =>
    POST(doorRequest('email-otp/' + path, { email, otp, type, password: replacementPassword }));
  if (type === 'email-verification') {
    await sqlClient`update "user" set "emailVerified" = false
      where id in (${target.id}, ${control.id})`;
  }
  expect((await redeem(control.email, await issue(control.email))).status).toBe(200);
  const code = await issue(target.email);
  await close(target.id);
  const before = await readDoorAccount(target.id);
  const proof = () => sqlClient`select id, md5(value) as digest from verification
    where identifier like ${'%' + target.email}`;
  const challenge = await proof();
  expect(await challenges(target.email)).toHaveLength(1);
  const missing = await outcome(await redeem(uniqueEmail('absent'), code));
  expect(missing).toMatchObject({ status: 400, body: { code: 'INVALID_OTP' } });
  expect(await outcome(await redeem(target.email, code))).toEqual(missing);
  expect(await proof()).toEqual(challenge);
  expect(await readDoorAccount(target.id)).toEqual(before);
}

export async function assertValidationBeforeDenial(
  { id, email }: Member,
  close: (id: string) => Promise<void>
) {
  const free = uniqueEmail('unused');
  const missingPassword = (address: string) => {
    const request = doorRequest('sign-in/email', { email: address });
    request.headers.set('x-tenant-id', 'tenant_ks');
    return POST(request).then(outcome);
  };
  const invalid = await missingPassword(free);
  expect(invalid).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
  expect(await missingPassword(email)).toEqual(invalid);
  await close(id);
  const shortReset = (address: string) =>
    POST(
      doorRequest('email-otp/reset-password', {
        email: address,
        otp: '123456',
        password: 'short',
      })
    ).then(outcome);
  const short = await shortReset(free);
  expect(short).toMatchObject({ status: 400, body: { code: 'PASSWORD_TOO_SHORT' } });
  expect(await shortReset(email)).toEqual(short);
}

export async function assertSessionRace(id: string, close: (tx: TransactionSql) => Promise<void>) {
  const { adapter } = await auth.$context;
  const before = await readDoorAccount(id);
  const insert = () =>
    adapter.create({
      model: 'session',
      data: {
        userId: id,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 60000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
  let pending: Promise<unknown> | undefined;
  let failure: unknown;
  try {
    await sqlClient.begin(async tx => {
      await tx`set local lock_timeout = '3s'`;
      await tx`lock table public."session" in share mode`;
      pending = insert().then(
        () => null,
        (error: unknown) => error
      );
      // Prove the real adapter's INSERT is in flight before committing the fence.
      await expect
        .poll(
          async () => {
            const [row] = await tx`select exists (
          select from pg_locks where relation = 'public.session'::regclass
            and mode = 'RowExclusiveLock' and not granted
            and pg_backend_pid() = any(pg_blocking_pids(pid))
        ) as waiting`;
            return row?.waiting;
          },
          { timeout: 5000 }
        )
        .toBe(true);
      await close(tx);
    });
  } finally {
    failure = await pending;
  }
  expect(failure).toMatchObject({ cause: { code: '42501' } });
  expect(await readDoorAccount(id)).toEqual(before);
}

export async function assertReaderOutage(
  { id, email }: Member,
  withLock: (check: () => Promise<void>) => Promise<void>
) {
  const login = await signIn(email);
  expect(login.status).toBe(200);
  const headers = { cookie: cookieHeaderFrom(login) };
  const session = () => GET(new Request(doorOrigin + '/api/auth/get-session', { headers }));
  expect((await (await session()).json()).user.id).toBe(id);
  const before = await readDoorAccount(id);
  const free = uniqueEmail('outage');
  const missingLogin = await outcome(await signIn(free));
  const missingReset = await outcome(await reset(free));
  expect(missingLogin.status).toBe(401);
  expect(missingReset.status).toBe(200);

  const reader = dbAdmin.$client;
  expect(reader.options.max).toBe(1);
  const [previous] = await reader`show lock_timeout`;
  const report = vi.spyOn(console, 'error');
  try {
    await reader`set lock_timeout = '250ms'`;
    await withLock(async () => {
      // A genuine PostgreSQL lock timeout, isolated to the fence. No DDL or grant changes.
      await expect(reader`select public.member_sign_in_closed(${id})`).rejects.toMatchObject({
        code: '55P03',
      });
      expect(await outcome(await signIn(email))).toEqual(missingLogin);
      expect(await outcome(await reset(email))).toEqual(missingReset);
      expect(await outcome(await POST(sendRequest(email)))).toEqual({
        status: 200,
        body: { success: true },
      });
      expect(await (await session()).json()).toBeNull();
      expect(report).toHaveBeenCalledWith('[auth] member fence unavailable');
    });
  } finally {
    report.mockRestore();
    await reader`select set_config('lock_timeout', ${previous!.lock_timeout}, false)`;
  }
  expect(await readDoorAccount(id)).toEqual(before);
  expect(await challenges(email)).toHaveLength(0);
  expect((await (await session()).json()).user.id).toBe(id);
}
