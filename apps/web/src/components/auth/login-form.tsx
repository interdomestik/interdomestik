'use client';

import { useLoginHandoff, type LoginHandoffSubmission } from './login-navigation-cancellation';

import {
  resolveLoginTenantHint,
  resolveSocialOnboardingTenantContext,
} from '@/components/auth/login-tenant-hint';
import { authClient } from '@/lib/auth-client';
import { startCriticalAction } from '@/lib/observability/critical-action';
import { getValidatedLocaleFromPathname } from '@/lib/canonical-routes';
import { getPublicMembershipEntryHref } from '@/lib/public-membership-entry';
import { isAdmin } from '@/lib/roles.core';
import { LoginError, LoginFrame, LoginPasswordField, loginCardPadding } from './login-form-parts';
import {
  emitPostLoginFailureTelemetry,
  resolveAuthenticatedRole,
  resolvePostLoginTarget,
} from './login-post-authentication';
import { Button, CardContent, Checkbox, Input, Label } from '@interdomestik/ui';
import { Code } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { buildSocialOnboardingPayload } from './register-onboarding-payload';

export function LoginForm({
  githubOAuthEnabled = false,
  salesOpen = true,
  tenantId,
}: {
  githubOAuthEnabled?: boolean;
  /** New membership sales; the sign-in page reads the switch and passes it. */
  salesOpen?: boolean;
  tenantId?: string;
}) {
  const t = useTranslations('auth.login');
  const common = useTranslations('common');
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const planIdFromQuery = searchParams.get('plan') || undefined;
  const nextPathFromQuery = searchParams.get('next');
  const resolvedTenantId = resolveLoginTenantHint(searchParams, tenantId);
  // Social sign-up needs a validated onboarding intent, which keeps its own booking context; the
  // password payload above stays identity-only.
  const socialOnboarding = resolveSocialOnboardingTenantContext(searchParams, tenantId);
  const signupHref = getPublicMembershipEntryHref(planIdFromQuery);
  const { loading, setLoading, activeSubmission, observeHandoff } = useLoginHandoff();
  const [error, setError] = React.useState<string | null>(null);
  const locale = getValidatedLocaleFromPathname(pathname);

  return (
    <LoginFrame salesOpen={salesOpen} signupHref={signupHref}>
      <CardContent className={loginCardPadding}>
        <form
          method="POST"
          className="space-y-3 sm:space-y-4"
          data-testid="login-form"
          onSubmit={async e => {
            e.preventDefault();
            if (activeSubmission.current) return;
            const submission: LoginHandoffSubmission = { handoffStarted: false };
            activeSubmission.current = submission;
            const monitoring = startCriticalAction('login_submit');
            setError(null);
            setLoading(true);

            const formData = new FormData(e.currentTarget);
            const email = formData.get('email') as string;
            const password = formData.get('password') as string;

            try {
              const { error } = await authClient.signIn.email({
                email,
                password,
                ...(resolvedTenantId ? { additionalData: { tenantId: resolvedTenantId } } : {}),
              });

              if (error) {
                monitoring.finish('rejected');
                setError(error.message || t('error'));
                setLoading(false);
                return;
              }

              const { role, hasAdminAccess, timedOut } = await resolveAuthenticatedRole();

              if (!role || timedOut) {
                monitoring.finish('unexpected');
                emitPostLoginFailureTelemetry(
                  'post_login_sync_timeout',
                  pathname,
                  resolvedTenantId
                );
                setError(t('error'));
                setLoading(false);
                return;
              }

              if (isAdmin(role) && !hasAdminAccess) {
                monitoring.finish('rejected');
                setError(t('error'));
                setLoading(false);
                return;
              }

              const continuation = resolvePostLoginTarget({
                role,
                locale,
                nextPathFromQuery,
                planIdFromQuery,
                hash: globalThis.location.hash,
              });
              if (continuation.kind === 'unsupported_role') {
                monitoring.finish('unexpected');
                emitPostLoginFailureTelemetry(
                  'unsupported_redirect_target',
                  pathname,
                  resolvedTenantId
                );
                setError(`${t('error')} (Unsupported account role)`);
                setLoading(false);
                return;
              }

              // Hard navigation reloads the authenticated session.
              monitoring.finish('navigation_started');
              submission.handoffStarted = true;
              observeHandoff(submission, continuation.target);
              globalThis.location.assign(continuation.target);
            } catch {
              submission.handoffStarted = false;
              monitoring.finish('unexpected');
              setError(t('error'));
              setLoading(false);
            } finally {
              if (activeSubmission.current === submission && !submission.handoffStarted) {
                submission.cleanupCancellation?.();
                activeSubmission.current = null;
                setLoading(false);
              }
            }
          }}
        >
          <LoginError message={error} />
          <div className="space-y-2">
            <Label htmlFor="email" className="block font-semibold">
              {t('email')}
            </Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder={t('emailPlaceholder')}
              required
              autoComplete="email"
              className="px-[12px] placeholder:text-[min(1em,6vw)]"
              suppressHydrationWarning
              disabled={loading}
              data-testid="login-email"
            />
          </div>
          <LoginPasswordField disabled={loading} locale={locale} data-testid="login-password" />
          <div className="relative flex min-h-[44px] items-center gap-3">
            <Checkbox
              id="remember"
              className="relative z-10 !size-6 !min-h-0 !rounded-[6px] border-[hsl(var(--input))]"
              disabled={loading}
            />
            <Label
              htmlFor="remember"
              className="cursor-pointer select-none font-normal text-muted-foreground before:absolute before:inset-0"
            >
              {t('rememberMe')}
            </Label>
          </div>
          <Button
            type="submit"
            className="w-full px-4 py-3"
            disabled={loading}
            data-testid="login-submit"
          >
            {loading ? (
              <div className="flex min-w-0 flex-wrap items-center justify-center gap-2">
                <span className="size-4 motion-safe:animate-spin rounded-full border-2 border-current border-t-transparent" />
                {common('loading')}
              </div>
            ) : (
              t('submit')
            )}
          </Button>

          {githubOAuthEnabled ? (
            <>
              <div className="flex items-center gap-4 my-6">
                <div className="flex-1 h-px bg-border/50" />
                <span className="text-sm text-muted-foreground">{common('or')}</span>
                <div className="flex-1 h-px bg-border/50" />
              </div>

              <Button
                variant="outline"
                type="button"
                className="w-full px-4 py-3 text-primary"
                disabled={loading}
                onClick={async () => {
                  await authClient.signIn.social({
                    provider: 'github',
                    callbackURL:
                      globalThis.location.href || `${globalThis.location.origin}/${locale}/login`,
                    ...(socialOnboarding
                      ? buildSocialOnboardingPayload(
                          socialOnboarding.tenantId,
                          socialOnboarding.deferred
                        )
                      : {}),
                  });
                }}
              >
                <Code className="mr-2 h-4 w-4" />
                GitHub
              </Button>
            </>
          ) : null}
        </form>
      </CardContent>
    </LoginFrame>
  );
}
