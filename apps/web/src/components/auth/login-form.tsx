'use client';

import { useLoginHandoff, type LoginHandoffSubmission } from './login-navigation-cancellation';

import {
  resolveLoginTenantHint,
  resolveSocialOnboardingTenantContext,
} from '@/components/auth/login-tenant-hint';
import { Link } from '@/i18n/routing';
import { authClient } from '@/lib/auth-client';
import { startCriticalAction } from '@/lib/observability/critical-action';
import { getValidatedLocaleFromPathname } from '@/lib/canonical-routes';
import { getPublicMembershipEntryHref } from '@/lib/public-membership-entry';
import { isAdmin } from '@/lib/roles.core';
import {
  emitPostLoginFailureTelemetry,
  resolveAuthenticatedRole,
  resolvePostLoginTarget,
} from './login-post-authentication';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  Checkbox,
  Input,
  Label,
} from '@interdomestik/ui';
import { Code, Eye, EyeOff, Shield } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { buildSocialOnboardingPayload } from './register-onboarding-payload';

export function LoginForm({
  githubOAuthEnabled = false,
  tenantId,
}: {
  githubOAuthEnabled?: boolean;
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
  const [showPassword, setShowPassword] = React.useState(false);
  const locale = getValidatedLocaleFromPathname(pathname);

  return (
    <Card className="w-full min-w-0 max-w-md [overflow-wrap:anywhere] motion-safe:animate-fade-in border-none bg-white/80 shadow-xl ring-1 ring-[hsl(var(--border))] backdrop-blur-lg dark:bg-white/5 dark:ring-white/10">
      <CardHeader className="space-y-1 px-[16px] py-4 text-center sm:p-6">
        <Link
          href="/"
          aria-label={common('portalError.home')}
          className="mb-1 flex min-h-[44px] items-center justify-center motion-safe:transition-transform motion-safe:hover:scale-105 sm:mb-6"
        >
          <Shield aria-hidden="true" className="h-8 w-8 text-primary sm:h-10 sm:w-10" />
        </Link>
        <h2 className="text-xl font-bold leading-snug sm:text-2xl">{t('title')}</h2>
        <CardDescription className="text-muted-foreground">{t('subtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="px-[16px] pb-4 sm:p-6 sm:pt-0">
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
          {error && (
            <div className="p-3 text-sm text-red-500 bg-red-500/10 border border-red-500/20 rounded-md">
              {error}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="email" className="block text-base leading-snug">
              {t('email')}
            </Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder={t('emailPlaceholder')}
              required
              autoComplete="email"
              className="h-12 bg-background/50 px-[12px] placeholder:text-[min(1em,6vw)] focus:bg-background"
              suppressHydrationWarning
              disabled={loading}
              data-testid="login-email"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password" className="block text-base leading-snug">
              {t('password')}
            </Label>
            <div className="relative">
              <Input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                required
                autoComplete="current-password"
                className="h-12 bg-background/50 pl-[12px] pr-[56px] focus:bg-background"
                suppressHydrationWarning
                disabled={loading}
                data-testid="login-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-[4px] top-1/2 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                aria-label={showPassword ? t('hidePassword') : t('showPassword')}
              >
                {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              </button>
            </div>
            <div className="flex justify-end">
              <Link
                href="/forgot-password"
                className="flex min-h-[44px] items-center text-right text-sm font-medium text-primary hover:underline"
              >
                {t('forgotPassword')}
              </Link>
            </div>
          </div>
          <div className="relative flex min-h-[44px] items-center gap-3">
            <Checkbox id="remember" className="relative z-10" disabled={loading} />
            <Label
              htmlFor="remember"
              className="cursor-pointer select-none text-sm font-normal leading-snug text-muted-foreground before:absolute before:inset-0"
            >
              {t('rememberMe')}
            </Label>
          </div>
          <div className="pt-2">
            <Button
              type="submit"
              className="h-auto min-h-[56px] w-full whitespace-normal border-none px-[12px] py-3 font-semibold brand-gradient shadow-lg hover:opacity-90 [@media(any-pointer:coarse)]:min-h-[56px]"
              size="lg"
              disabled={loading}
              data-testid="login-submit"
            >
              {loading ? (
                <div className="flex min-w-0 flex-wrap items-center justify-center gap-2">
                  <span className="size-4 motion-safe:animate-spin rounded-full border-2 border-white border-t-transparent" />
                  {common('loading')}
                </div>
              ) : (
                t('submit')
              )}
            </Button>
          </div>

          {githubOAuthEnabled ? (
            <>
              <div className="flex items-center gap-4 my-6">
                <div className="flex-1 h-px bg-border/50" />
                <span className="text-xs uppercase text-muted-foreground/70 tracking-wider">
                  {common('or')}
                </span>
                <div className="flex-1 h-px bg-border/50" />
              </div>

              <Button
                variant="outline"
                type="button"
                className="h-auto min-h-[44px] w-full whitespace-normal bg-background/50"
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

          <p className="text-center text-sm text-[hsl(var(--muted-500))]">
            {t('noAccount')}{' '}
            <Link
              href={signupHref}
              className="inline-flex min-h-[44px] max-w-full items-center font-medium text-primary hover:underline"
            >
              {t('registerLink')}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
