// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ACQ-2c withdraws a pending reset token and sign-in OTP by raw SQL on Better Auth's private
// `verification` keys (different-email-recovery-store.ts). This pins those keys against the real
// 1.7.31 library, runs the store's predicates (same Drizzle expressions, here on SQLite) on its
// rows, and pins the store's source to those exact expressions: each withdrawal removes exactly the
// live challenge, which then fails, so a withdrawal cannot match zero rows through format drift.

const mocks = vi.hoisted(() => ({ mail: vi.fn(), otp: vi.fn() }));
vi.mock('next/server', () => ({
  after: (callback: () => Promise<void>) => {
    void callback();
  },
}));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
  verifyResetMailbox: () => Promise.resolve(),
}));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendPasswordResetEmail: mocks.mail,
  sendSignInOtpEmail: mocks.otp,
}));

import { and, eq, inArray, like, type AnyColumn } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import {
  localAuth,
  NEW_PASSWORD,
  post,
  seedMember,
  sqliteSchema,
} from './better-auth-sqlite.test-support';

const { verification } = sqliteSchema;

// The store's predicates, verbatim apart from the table (different-email-recovery-store.ts).
const RESET_TOKEN_PREFIX = 'reset-password:';
const canonical = (email: string) => email.trim().toLowerCase();
const resetTokenIdentifier = (token: string) => `${RESET_TOKEN_PREFIX}${token}`;
const signInOtpIdentifier = (email: string) => `sign-in-otp-${canonical(email)}`;
type Columns = { identifier: AnyColumn; value: AnyColumn };
const resetTokensOf = (table: Columns, userId: string) =>
  and(eq(table.value, userId), like(table.identifier, `${RESET_TOKEN_PREFIX}%`));
const resetTokenOf = (table: Columns, token: string, userId: string) =>
  and(eq(table.identifier, resetTokenIdentifier(token)), eq(table.value, userId));
const signInOtpsOf = (table: Columns, emails: readonly string[]) =>
  inArray(table.identifier, emails.map(signInOtpIdentifier));

async function harness() {
  const local = localAuth({ store: 'drizzle-sqlite' });
  const email = 'keys.member@example.test';
  const userId = await seedMember(local.auth, email);
  const rows = () => local.db!.select().from(verification);
  return { ...local, db: local.db!, email, userId, rows };
}

async function mailedResetToken(auth: ReturnType<typeof localAuth>['auth'], email: string) {
  mocks.mail.mockClear();
  expect((await post(auth, '/request-password-reset', { email, redirectTo: '/r' })).status).toBe(
    200
  );
  return new URL(String(mocks.mail.mock.calls[0]?.[1])).pathname.split('/').at(-1)!;
}

async function sentSignInOtp(auth: ReturnType<typeof localAuth>['auth'], email: string) {
  mocks.otp.mockClear();
  const sent = await post(auth, '/email-otp/send-verification-otp', { email, type: 'sign-in' });
  expect(sent.status).toBe(200);
  await vi.waitFor(() => expect(mocks.otp).toHaveBeenCalledTimes(1));
  return String(mocks.otp.mock.calls[0]?.[1]);
}

describe('Better Auth 1.7 verification keys used by the ACQ-2c store', () => {
  beforeEach(() => vi.clearAllMocks());

  it('the store withdraws with exactly the expressions exercised here', () => {
    const store = readFileSync(
      new URL('./different-email-recovery-store.ts', import.meta.url),
      'utf8'
    );
    for (const expression of [
      "const RESET_PREFIX = 'reset-password:';",
      'const canonical = (email: string) => email.trim().toLowerCase();',
      'and(eq(verification.value, userId), like(verification.identifier, `${RESET_PREFIX}%`))',
      '`sign-in-otp-${canonical(email)}`',
      'inArray(verification.identifier, signInIdentifiers)',
      'and(eq(verification.identifier, `${RESET_PREFIX}${token}`), eq(verification.value, userId))',
    ])
      expect(store).toContain(expression);
  });

  it('a reset token is stored as reset-password:<token> with the user id as its value', async () => {
    const { auth, email, userId, rows } = await harness();
    const token = await mailedResetToken(auth, email);
    expect((await rows()).map(row => [row.identifier, row.value])).toEqual([
      [resetTokenIdentifier(token), userId],
    ]);
    expect(resetTokenIdentifier(token).startsWith(RESET_TOKEN_PREFIX)).toBe(true);
  });

  it('a sign-in OTP is stored under sign-in-otp-<lower-case email>', async () => {
    const { auth, email, rows } = await harness();
    await sentSignInOtp(auth, 'Keys.Member@Example.TEST');
    expect((await rows()).map(row => row.identifier)).toEqual([signInOtpIdentifier(email)]);
    expect(signInOtpIdentifier('  Keys.Member@Example.TEST ')).toBe(signInOtpIdentifier(email));
  });

  it('control: without withdrawal the token resets and the OTP signs in', async () => {
    const { auth, email } = await harness();
    const token = await mailedResetToken(auth, email);
    const otp = await sentSignInOtp(auth, email);
    expect((await post(auth, '/sign-in/email-otp', { email, otp })).status).toBe(200);
    expect((await post(auth, '/reset-password', { token, newPassword: NEW_PASSWORD })).status).toBe(
      200
    );
  });

  it('the email-change withdrawal removes exactly the live token and OTP, which then fail', async () => {
    const { auth, db, email, userId, rows } = await harness();
    const token = await mailedResetToken(auth, email);
    const otp = await sentSignInOtp(auth, email);
    await db.insert(verification).values({
      id: 'unrelated',
      identifier: 'reset-password:someone-else',
      value: 'other-user',
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const tokens = await db
      .delete(verification)
      .where(resetTokensOf(verification, userId))
      .returning();
    const otps = await db
      .delete(verification)
      .where(signInOtpsOf(verification, [email, `moved-${email}`]))
      .returning();

    expect(tokens.map(row => row.identifier)).toEqual([resetTokenIdentifier(token)]);
    expect(otps.map(row => row.identifier)).toEqual([signInOtpIdentifier(email)]);
    expect((await rows()).map(row => row.id)).toEqual(['unrelated']);
    expect((await post(auth, '/sign-in/email-otp', { email, otp })).status).toBe(400);
    expect((await post(auth, '/reset-password', { token, newPassword: NEW_PASSWORD })).status).toBe(
      400
    );
  });

  it('the stale-mailbox withdrawal removes only that token of that user', async () => {
    const { auth, db, email, userId } = await harness();
    const token = await mailedResetToken(auth, email);
    const wrongOwner = await db
      .delete(verification)
      .where(resetTokenOf(verification, token, 'other-user'))
      .returning();
    expect(wrongOwner).toEqual([]);
    const withdrawn = await db
      .delete(verification)
      .where(resetTokenOf(verification, token, userId))
      .returning();
    expect(withdrawn.map(row => row.identifier)).toEqual([resetTokenIdentifier(token)]);
    expect((await post(auth, '/reset-password', { token, newPassword: NEW_PASSWORD })).status).toBe(
      400
    );
  });
});
