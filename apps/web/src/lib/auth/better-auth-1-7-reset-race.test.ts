// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ACQ-2c: a reset ends every session of its user. Better Auth 1.7.31 revokes the sessions before it
// writes the new hash, without a transaction on these adapters, so an old-password sign-in that
// lands between the two kept a session past the reset (Astra, better-auth-17 review, BLOCKER 1).
// The reset-completion plugin revokes again after the write. The race is forced deterministically:
// the sign-in runs from the account-update hook, i.e. after the library's revoke and before its
// password write.

const mocks = vi.hoisted(() => ({ mail: vi.fn() }));
vi.mock('next/server', () => ({ after: () => undefined }));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
  verifyResetMailbox: () => Promise.resolve(),
}));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendPasswordResetEmail: mocks.mail,
  sendSignInOtpEmail: vi.fn(),
}));

import {
  localAuth,
  NEW_PASSWORD,
  PASSWORD,
  post,
  seedMember,
  sessionUserId,
  signIn,
  type LocalAuth,
  type StoreKind,
} from './better-auth-sqlite.test-support';

async function racedReset(store: StoreKind, withoutPluginInit = false) {
  const race: { run?: () => Promise<void>; cookie?: string | null } = {};
  const { auth } = localAuth({
    store,
    withoutPluginInit,
    databaseHooks: {
      account: {
        update: {
          before: async () => {
            const run = race.run;
            race.run = undefined;
            await run?.();
          },
        },
      },
    },
  });
  const email = `race-${store}@example.test`;
  const userId = await seedMember(auth, email);
  const before = await signIn(auth, email, PASSWORD);
  expect(before).toBeTruthy();
  mocks.mail.mockClear();
  expect((await post(auth, '/request-password-reset', { email, redirectTo: '/r' })).status).toBe(
    200
  );
  const token = new URL(String(mocks.mail.mock.calls[0]?.[1])).pathname.split('/').at(-1)!;

  race.run = async () => {
    race.cookie = await signIn(auth, email, PASSWORD);
  };
  const reset = await post(auth, '/reset-password', { token, newPassword: NEW_PASSWORD });
  return { auth, userId, email, before: before!, raced: race.cookie, reset };
}

async function liveSessions(auth: LocalAuth, userId: string) {
  const context = await auth.$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

describe.each<StoreKind>(['memory', 'drizzle-sqlite'])(
  'reset against a racing sign-in (%s)',
  store => {
    beforeEach(() => vi.clearAllMocks());

    it('control: the bare library leaves the raced old-password session valid', async () => {
      const run = await racedReset(store, true);
      expect(run.reset.status).toBe(200);
      expect(run.raced, 'the old password still signed in mid-reset').toBeTruthy();
      expect(await sessionUserId(run.auth, run.raced!)).toBe(run.userId);
    });

    it('no session from before the password write survives the reset', async () => {
      const run = await racedReset(store);
      expect(run.reset.status).toBe(200);
      expect(run.raced, 'the old password still signed in mid-reset').toBeTruthy();
      expect(await sessionUserId(run.auth, run.raced!)).toBeNull();
      expect(await sessionUserId(run.auth, run.before)).toBeNull();
      expect(await liveSessions(run.auth, run.userId)).toBe(0);
      expect(await signIn(run.auth, run.email, PASSWORD)).toBeNull();
      const fresh = await signIn(run.auth, run.email, NEW_PASSWORD);
      expect(await sessionUserId(run.auth, fresh!)).toBe(run.userId);
    });
  }
);
