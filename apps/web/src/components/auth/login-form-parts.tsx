'use client';

import { Link } from '@/i18n/routing';
import { MEMBERSHIP_STORY_HREF } from '@/lib/public-membership-entry';
import { Card, CardContent, CardDescription, CardHeader, Input, Label } from '@interdomestik/ui';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

// Presentation of the sign-in screen. Submission, continuation and recovery stay in login-form.tsx.
const CARD = 'rounded-2xl bg-card shadow-[0_4px_16px_#243f6408] sm:rounded-[1.25rem]';
export const loginCardPadding = 'p-3.5 sm:p-6';
const TEXT_LINK =
  'inline-flex min-h-[44px] max-w-full items-center rounded-md font-semibold text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline';

export function LoginError({ message }: Readonly<{ message: string | null }>) {
  if (!message) return null;
  return (
    <div
      role="alert"
      data-testid="login-error"
      className="rounded-xl border border-[hsl(var(--destructive))] bg-[hsl(var(--destructive-soft))] px-3.5 py-3 font-semibold text-[hsl(var(--destructive-soft-foreground))]"
    >
      {message}
    </div>
  );
}

export function LoginPasswordField({
  disabled,
  locale,
  'data-testid': testId,
}: Readonly<{ disabled: boolean; locale: string; 'data-testid': string }>) {
  const t = useTranslations('auth.login');
  const [showPassword, setShowPassword] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor="password" className="block font-semibold">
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
          className="pl-[12px] pr-[56px]"
          suppressHydrationWarning
          disabled={disabled}
          data-testid={testId}
        />
        <button
          type="button"
          onClick={() => setShowPassword(!showPassword)}
          className="absolute right-[4px] top-1/2 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4"
          aria-label={showPassword ? t('hidePassword') : t('showPassword')}
        >
          {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      {/* A document navigation: a client one keeps this page mounted, hidden, beside the next
          form, with the same field ids and whatever was typed here. */}
      <a href={`/${locale}/forgot-password`} className={TEXT_LINK}>
        {t('forgotPassword')}
      </a>
    </div>
  );
}

type MembershipEntry = Readonly<{
  /** Without open sales the card tells about the membership instead of leading to a price page. */
  salesOpen: boolean;
  signupHref: string;
}>;

function LoginMembershipCard({ salesOpen, signupHref }: MembershipEntry) {
  const t = useTranslations('auth.login');
  return (
    <Card className={`w-full min-w-0 ${CARD}`}>
      <CardContent className={`grid gap-3 ${loginCardPadding}`}>
        <h2 className="tracking-[-0.035em]">{t('noAccount')}</h2>
        {salesOpen ? null : <p className="text-muted-foreground">{t('closedNote')}</p>}
        <Link
          href={salesOpen ? signupHref : MEMBERSHIP_STORY_HREF}
          className="flex min-h-[47px] w-full items-center justify-center rounded-xl border border-[hsl(var(--border-strong))] bg-card px-4 py-3 text-center font-semibold text-primary hover:bg-[hsl(var(--primary-soft))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
        >
          {t(salesOpen ? 'registerLink' : 'closedLink')}
        </Link>
      </CardContent>
    </Card>
  );
}

function LoginHomeLink() {
  const common = useTranslations('common');
  return (
    <div className="flex justify-center border-t border-border pt-4">
      <Link href="/" className={TEXT_LINK}>
        {common('portalError.home')}
      </Link>
    </div>
  );
}

export function LoginFrame({
  salesOpen,
  signupHref,
  children,
}: MembershipEntry & Readonly<{ children: ReactNode }>) {
  const t = useTranslations('auth.login');
  return (
    <div className="grid w-full min-w-0 gap-4 [overflow-wrap:anywhere]">
      <Card className={`w-full min-w-0 border-[hsl(var(--info-border))] ${CARD}`}>
        <CardHeader className={`space-y-1 ${loginCardPadding} pb-0 sm:pb-0`}>
          <h1 className="tracking-[-0.04em]">{t('title')}</h1>
          <CardDescription className="text-base text-muted-foreground">
            {t('subtitle')}
          </CardDescription>
        </CardHeader>
        {children}
      </Card>
      <LoginMembershipCard salesOpen={salesOpen} signupHref={signupHref} />
      <LoginHomeLink />
    </div>
  );
}
