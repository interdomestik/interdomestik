import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { getFreeStartDraftAccount } from '@/actions/free-start-drafts';
import { ClaimDraftIntake } from '@/components/claims/claim-draft-intake';
import { evaluateNeutralOtpHost } from '@/app/api/auth/[...all]/neutral-otp-boundary';
import { loadMessagesForNamespaces } from '@/i18n/messages';
import { Link } from '@/i18n/routing';
import { resolveDefaultPublicTenantId } from '@/lib/tenant/tenant-hosts';
import { hasActiveMembership } from '@interdomestik/domain-membership-billing/subscription';
import { ensureTenantId } from '@interdomestik/shared-auth';
import { Button } from '@interdomestik/ui';
import { ShieldAlert } from 'lucide-react';
import { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';

const DIASPORA_CLAIM_SOURCES = ['diaspora-green-card'] as const;
const DIASPORA_CLAIM_COUNTRIES = ['DE', 'CH', 'AT', 'IT'] as const;
const DIASPORA_INCIDENT_LOCATIONS = ['abroad'] as const;

export type ClaimStartHandoffContext = {
  source: (typeof DIASPORA_CLAIM_SOURCES)[number];
  country: (typeof DIASPORA_CLAIM_COUNTRIES)[number];
  incidentLocation: (typeof DIASPORA_INCIDENT_LOCATIONS)[number];
};

type ClaimQuery = Record<string, string | string[] | undefined>;

export function resolveClaimStartHandoff(query: ClaimQuery): ClaimStartHandoffContext | null {
  if (
    !query.source ||
    !query.country ||
    !query.incidentLocation ||
    !DIASPORA_CLAIM_SOURCES.includes(query.source as ClaimStartHandoffContext['source']) ||
    !DIASPORA_CLAIM_COUNTRIES.includes(query.country as ClaimStartHandoffContext['country']) ||
    !DIASPORA_INCIDENT_LOCATIONS.includes(
      query.incidentLocation as ClaimStartHandoffContext['incidentLocation']
    )
  ) {
    return null;
  }

  return {
    source: query.source as ClaimStartHandoffContext['source'],
    country: query.country as ClaimStartHandoffContext['country'],
    incidentLocation: query.incidentLocation as ClaimStartHandoffContext['incidentLocation'],
  };
}

export function resolveNeutralOtpHost(): string | null {
  const configured = process.env.IDA_HOST?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured.includes('://') ? configured : `http://${configured}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    const authority = url.host.toLowerCase();
    return evaluateNeutralOtpHost(new Headers({ host: authority })) ? authority : null;
  } catch {
    return null;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `New Claim | Interdomestik`,
  };
}

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<ClaimQuery>;
};

export default async function NewClaimPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'claims' });
  const query = await searchParams;
  const preselectedCategory = typeof query.category === 'string' ? query.category : undefined;
  const handoffContext = resolveClaimStartHandoff(query);
  const neutralOtpHost = resolveNeutralOtpHost();

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session } = admission.authorized;

  const tenantId = ensureTenantId(session);
  // Membership is read under the session's own authority; without one there is no access.
  const { authority } = admission.authorized;
  const hasAccess = authority ? await hasActiveMembership(session.user.id, authority) : false;
  const managerOnly =
    !hasAccess &&
    Object.getPrototypeOf(query) === Object.prototype &&
    Object.keys(query).length === 1 &&
    query.mode === 'drafts' &&
    evaluateNeutralOtpHost(await headers()) &&
    (session.user.role === 'member' || session.user.role === 'user') &&
    tenantId === resolveDefaultPublicTenantId();

  if (!hasAccess && !managerOnly) {
    return (
      <div
        className="flex min-w-0 flex-col [overflow-wrap:anywhere] sm:h-full"
        data-testid="new-claim-page-ready"
      >
        <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex min-h-16 items-center px-3 py-3 sm:px-6">
            <h1 className="text-lg font-bold leading-[1.35]">{t('new')}</h1>
          </div>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="flex flex-col items-center max-w-md mx-auto space-y-4">
            <div className="bg-orange-100 p-4 rounded-full dark:bg-orange-900/20">
              <ShieldAlert className="h-10 w-10 text-orange-600 dark:text-orange-400" />
            </div>
            <h2 className="text-2xl font-bold">{t('gate.membership_required_title')}</h2>
            <p className="text-muted-foreground">{t('gate.membership_required_message')}</p>
            <Button
              asChild
              className="mt-4 h-auto min-h-14 w-full whitespace-normal bg-orange-700 py-3 text-white hover:bg-orange-800 sm:w-auto [@media(any-pointer:coarse)]:min-h-14"
            >
              <Link href="/pricing">{t('gate.view_plans')}</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const accountResult = await getFreeStartDraftAccount();
  const draftAccount =
    accountResult.ok &&
    accountResult.expectedContext.ownerUserId === session.user.id &&
    accountResult.expectedContext.tenantId === tenantId
      ? {
          emailVerified: accountResult.emailVerified,
          expectedContext: accountResult.expectedContext,
        }
      : { emailVerified: false, expectedContext: { ownerUserId: session.user.id, tenantId } };
  const freeStartMessages = await loadMessagesForNamespaces(locale, ['freeStart']);

  return (
    <div
      className="flex min-w-0 flex-col [overflow-wrap:anywhere] sm:h-full"
      data-testid="new-claim-page-ready"
    >
      <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex min-h-16 items-center px-3 py-3 sm:px-6">
          <h1 className="text-lg font-bold leading-[1.35]">{t('new')}</h1>
        </div>
      </div>
      <div className="min-w-0 flex-1 px-2 py-4 sm:p-6">
        <ClaimDraftIntake
          freeStartMessages={freeStartMessages}
          draftAccount={draftAccount}
          locale={locale}
          initialCategory={preselectedCategory}
          tenantId={tenantId}
          neutralOtpHost={neutralOtpHost}
          handoffContext={handoffContext}
          managerOnly={managerOnly}
        />
      </div>
    </div>
  );
}

export { generateViewport } from '@/app/_segment-exports';
