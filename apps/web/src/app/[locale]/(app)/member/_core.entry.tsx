import { membershipTone, type MembershipTone } from '@/components/dashboard/membership-tone';
import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { MemberRoleShell } from '@/components/shell/member-role-shell';
import { toClientShellUser } from '@/components/shell/client-shell-user';
import { NavigationFeedback } from '@/components/shell/navigation-feedback';
import { SignedInTab } from '@/components/shell/signed-in-tab';
import { APP_NAMESPACES, pickMessages } from '@/i18n/messages';
import { getCanonicalRouteForRole } from '@/lib/canonical-routes';
import { getMemberPortalMembership } from '@interdomestik/domain-member';
import * as Sentry from '@sentry/nextjs';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { withMemberActorRoleOnSession } from './actor-role-on-session';

export default async function DashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const sessionNonNull = admission.authorized.session;
  if (sessionNonNull.user.role === 'agent') {
    const agentHome = getCanonicalRouteForRole('agent', locale);
    if (!agentHome) notFound();
    redirect(`${agentHome}/workspace`);
  }

  const memberSession = withMemberActorRoleOnSession(sessionNonNull);
  const actorRoleOnSession = memberSession.user.role;
  const shellUser = toClientShellUser(memberSession.user);
  const canonical = getCanonicalRouteForRole(actorRoleOnSession, locale);
  if (canonical && actorRoleOnSession !== 'member') {
    redirect(canonical);
    return null;
  }

  // The frame does not wait for the membership; without an answer its tile stays white.
  const { authority } = admission.authorized;
  const membership = getMemberPortalMembership({
    authority,
    memberId: memberSession.user.id,
  }).then(membershipTone, (error: unknown): MembershipTone => {
    Sentry.captureException(error);
    return 'inactive';
  });

  // Load app-specific messages for client components
  const allMessages = await getMessages({ locale });
  const messages = pickMessages(allMessages, APP_NAMESPACES);

  return (
    <SignedInTab user={sessionNonNull.user} locale={locale}>
      <NextIntlClientProvider messages={messages} locale={locale}>
        <NavigationFeedback>
          <div data-testid="dashboard-page-ready">
            <MemberRoleShell user={shellUser} membership={membership}>
              {children}
            </MemberRoleShell>
          </div>
        </NavigationFeedback>
      </NextIntlClientProvider>
    </SignedInTab>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
