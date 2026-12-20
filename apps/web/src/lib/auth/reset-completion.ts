import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

/**
 * ACQ-2c: after Better Auth completed a password reset (token consumed, password written, sessions
 * revoked), the mailbox the link was mailed to counts as proven. Failed, invalid, expired or
 * replayed resets never reach this point with a successful result. A verification failure never
 * changes the completed reset; it is logged without content.
 */
export function resetCompletionPlugin(): BetterAuthPlugin {
  return {
    id: 'ida-reset-completion',
    /**
     * A reset ends every session of its user (ACQ-2c). Better Auth 1.7 revokes them before it writes
     * the new hash, and the Drizzle adapter runs without a transaction, so a sign-in with the old
     * password between the two kept a session past the reset. This revokes once more after the hash
     * is written (`onPasswordReset` runs only then), bound to this instance's own adapter. A revoke
     * failure fails the reset response; the new password is already in place.
     */
    init: context => ({
      options: {
        // `enabled` only satisfies the type: the app's own emailAndPassword options take precedence.
        emailAndPassword: {
          enabled: true,
          onPasswordReset: async ({ user }: { user: { id: string } }) => {
            await context.internalAdapter.deleteUserSessions(user.id);
          },
        },
      },
    }),
    hooks: {
      after: [
        {
          matcher: ctx => ctx.path === '/reset-password',
          handler: createAuthMiddleware(async ctx => {
            const returned = ctx.context.returned as { status?: unknown } | undefined;
            if (returned?.status !== true || returned instanceof Error) return;
            const token: unknown = ctx.body?.token || ctx.query?.token;
            if (typeof token !== 'string' || token.length === 0) return;
            try {
              const { verifyResetMailbox } = await import('./different-email-recovery-store');
              await verifyResetMailbox(token);
            } catch {
              console.error('[auth][reset] mailbox_verification_failed');
            }
          }),
        },
      ],
    },
  };
}
