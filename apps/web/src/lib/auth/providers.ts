import { compare, hash } from 'bcryptjs';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { after } from 'next/server';
import { readActivationMailBinding, readSignInMailBinding } from './mail-delivery-binding';
import { memberFencePlugin } from './member-sign-in-fence';
import { resetCompletionPlugin } from './reset-completion';
import { resetMailWaitsForAnswer } from './reset-mail-timing';
import { getGitHubSocialProvider } from './social-providers';

type AuthProviderEnv = {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  IDENTITY_PUBLIC_SIGN_UP?: string;
};

function logOtpDelivery(category: 'success' | 'failure'): void {
  if (process.env.OTP_CONTENT_FREE_LOGGING !== '1') return;
  const message = `[auth][email-otp] deferred_delivery_${category}`;
  if (category === 'failure') console.error(message);
  else console.info(message);
}

function scheduleSignInOtpDelivery(
  email: string,
  otp: string,
  localeHeader: string | null | undefined
): void {
  const binding = readSignInMailBinding();
  const expiresAt = Date.now() + 300_000;
  after(async () => {
    try {
      if (binding) {
        const { boundOtpTask } = await import('./mail-delivery');
        await boundOtpTask(binding, email, otp, localeHeader, expiresAt)();
        return;
      }
      const { normalizeSignInOtpLocale, sendSignInOtpEmail } = await import('../email');
      const locale = normalizeSignInOtpLocale(localeHeader);
      const result = await sendSignInOtpEmail(email, otp, locale);
      logOtpDelivery(result.success ? 'success' : 'failure');
    } catch {
      logOtpDelivery('failure');
    }
  });
}

export function buildAuthProviders(env: AuthProviderEnv = process.env as AuthProviderEnv) {
  const disableSignUp = env.IDENTITY_PUBLIC_SIGN_UP !== 'open';
  const githubProvider = getGitHubSocialProvider({
    GITHUB_CLIENT_ID: env.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: env.GITHUB_CLIENT_SECRET,
  });

  return {
    emailAndPassword: {
      enabled: true,
      disableSignUp,
      password: {
        hash: async (password: string) => hash(password, 10),
        verify: async ({ hash: hashedPassword, password }: { hash: string; password: string }) =>
          compare(password, hashedPassword),
      },
      resetPasswordTokenExpiresIn: 60 * 60, // 1 hour
      // A reset ends every session of that user (ACQ-2c), including first-password activation.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({
        user,
        url,
        token,
      }: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        user: any;
        url: string;
        token: string;
      }) => {
        // A rejection here never changes the generic API response; Better Auth absorbs it. A link
        // for a mailbox the account no longer uses is withdrawn and never mailed (ACQ-2c).
        const { releaseResetMailIfCurrent } = await import('./different-email-recovery-store');
        if (!(await releaseResetMailIfCurrent(user.id, token, user.email))) return;
        const { sendPasswordResetEmail } = await import('../email');
        const account =
          typeof user.tenantId === 'string' &&
          user.tenantId &&
          typeof user.id === 'string' &&
          user.id
            ? { tenantId: user.tenantId, subject: user.id, email: user.email }
            : null;
        const activation = readActivationMailBinding();
        if (activation) {
          const { binding } = activation;
          if (
            account?.tenantId !== binding.tenantId ||
            account.subject !== binding.subject ||
            account.email !== binding.email
          )
            return;
          const { sendBoundActivationMail } = await import('./mail-delivery');
          activation.result ??= sendBoundActivationMail(binding, url, Date.now() + 60 * 60_000);
          await activation.result;
          return;
        }
        if (resetMailWaitsForAnswer()) {
          await sendPasswordResetEmail(user.email, url, { account, event: token });
        } else {
          await sendPasswordResetEmail(user.email, url);
        }
      },
    },
    plugins: [
      memberFencePlugin(),
      emailOTP({
        sendVerificationOTP: async ({ email, otp, type }, context) => {
          if (type !== 'sign-in') {
            return;
          }

          const localeHeader = context?.request?.headers.get('x-interdomestik-locale');
          scheduleSignInOtpDelivery(email, otp, localeHeader);
        },
        storeOTP: 'hashed',
        expiresIn: 300,
        allowedAttempts: 3,
        resendStrategy: 'rotate',
        disableSignUp,
      }),
      resetCompletionPlugin(),
    ],
    ...(githubProvider
      ? {
          socialProviders: {
            github: githubProvider,
          },
        }
      : {}),
  };
}

export const authProviders = buildAuthProviders();
