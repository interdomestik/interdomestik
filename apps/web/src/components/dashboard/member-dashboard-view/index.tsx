import { parseSecureSaveCopy } from '@/app/[locale]/components/home/free-start-intake-shell/types';
// prettier-ignore
import { Bell, FileText, Handshake, MapPinned, Plane, ShieldAlert, UserRound } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { ActiveCaseSummary } from './active-case-summary';
import { DocumentVaultSummary } from './document-vault-summary';
import { getDraftManagerHref, getRoleRedirect } from './helpers';
import { resolveMemberHomeHero } from './hero-resolver';
import { MainServiceCard } from './main-service-card';
import { MemberHero } from './member-hero';
import { MobileBottomNav } from './mobile-bottom-nav';
import { NextStepCard } from './next-step-card';
import { PrimaryActionPanel } from './primary-action-panel';
import { TrustStrip } from './trust-strip';
import type { DashboardTranslator, MemberDashboardViewProps } from './types';
import { getNextStep } from './next-step';

export type { MemberDashboardViewProps } from './types';
export { getDashboardSupplementalData } from './data';

// prettier-ignore
const OPEN_STATUSES = new Set(['draft', 'submitted', 'verification', 'evaluation', 'negotiation', 'court']);

export async function MemberDashboardView({
  dataPromise,
  draftManagerAvailable = false,
  supplementalDataPromise,
  locale,
}: Readonly<MemberDashboardViewProps>) {
  // prettier-ignore
  const [memberTranslations, freeStartTranslations, data, supplementalData] = await Promise.all([getTranslations('dashboard.member_assistance'), getTranslations('freeStart'), dataPromise, supplementalDataPromise]);
  const t = memberTranslations as unknown as DashboardTranslator;
  const { member, claims } = data;
  const activeClaim = data.activeClaimId
    ? (claims.find(claim => claim.id === data.activeClaimId) ?? null)
    : null;

  const redirectPath = getRoleRedirect(member.role);
  if (redirectPath) {
    redirect(redirectPath);
  }

  const [subscription, documentsCount, subscriptionResolved = false] = supplementalData;
  // prettier-ignore
  const draftManagerHref = getDraftManagerHref(draftManagerAvailable, subscriptionResolved, Boolean(subscription), locale);
  const draftManagerLabel = parseSecureSaveCopy(freeStartTranslations.raw('secureSave')).manage
    .open;

  const hasAccess = Boolean(subscription) || member.role === 'agent';
  const activeCases = claims.filter(claim => OPEN_STATUSES.has(claim.status));
  const hero = resolveMemberHomeHero({
    activeClaim,
    isActive: hasAccess,
    locale,
  });
  const nextStep = getNextStep({
    activeClaim,
    hasClaims: claims.length > 0,
    isActive: hasAccess,
    locale,
    t,
  });

  // prettier-ignore
  const serviceCards = [
    { key: 'helpNow', href: `/${locale}/member/green-card`, icon: MapPinned, testId: 'home-cta-green-card' },
    { key: 'reportClaim', href: `/${locale}/member/claim-report`, icon: FileText, testId: 'home-cta-report' },
    { key: 'complaint', href: `/${locale}/member/help`, icon: ShieldAlert },
    { key: 'flightDelay', href: `/${locale}/member/diaspora`, icon: Plane, testId: 'diaspora-ribbon-cta' },
    { key: 'recovery', href: `/${locale}/member/help`, icon: Handshake },
  ];

  // prettier-ignore
  return (
<main
aria-labelledby="dashboard-heading"
className="min-h-dvh min-w-0 overflow-x-hidden bg-[#f4f7f5] px-3 py-2 text-slate-950 md:px-5 md:py-3 lg:px-8"
data-testid="member-dashboard-ready"
>
<div className="mx-auto flex max-w-[920px] flex-col gap-2 pb-[6.5rem] md:block md:space-y-4 md:pb-10">
<MemberTopBar isActive={hasAccess} locale={locale} t={t} />

<div className="space-y-1.5 md:space-y-4" data-testid="member-dashboard-priority-region">
{/* prettier-ignore */}
<MemberHero draftManagerHref={draftManagerHref} draftManagerLabel={draftManagerLabel} hero={hero} isActive={hasAccess} locale={locale} t={t} />

<div className="hidden md:block">
<NextStepCard nextStep={nextStep} t={t} />
</div>

{!hasAccess ? (
<section
className="hidden rounded-[1.5rem] border border-amber-300 bg-amber-50 p-5 md:block"
data-testid="member-inactive-boundary"
>
<h2 className="text-lg font-semibold text-amber-950">{t('inactive.title')}</h2>
<p className="mt-2 text-sm leading-6 text-amber-950">{t('inactive.body')}</p>
<a
href={`/${locale}/member/membership`}
className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-amber-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-900 focus-visible:ring-offset-2 sm:w-auto"
>
{t('inactive.cta')}
</a>
</section>
) : null}
</div>

<div
className="min-h-0 flex-1 space-y-2 md:space-y-4"
data-testid="member-dashboard-secondary-region"
>
<section
aria-labelledby="member-main-services-heading"
className="space-y-2 max-[360px]:space-y-0 md:space-y-4"
>
<div className="flex items-end justify-between gap-3 max-[360px]:hidden md:block">
<p className="hidden text-xs font-semibold uppercase tracking-wide text-emerald-800 md:block">
{t('services.kicker')}
</p>
<h2
id="member-main-services-heading"
className="hidden text-base font-bold tracking-tight text-slate-950 md:mt-1 md:block md:text-2xl md:font-semibold"
>
{t('services.title')}
</h2>
</div>
<div className="flex items-start justify-between gap-1 px-1 md:grid md:grid-cols-2 md:gap-3 md:px-0">
{serviceCards.map(service => {
const card = (
<div key={service.key} data-testid="member-service-ecosystem-card">
<MainServiceCard
key={service.key}
href={service.href}
icon={service.icon}
mobileLabel={t(`services.cards.${service.key}.mobile`)}
situation={t(`services.cards.${service.key}.situation`)}
testId={service.testId}
title={t(`services.cards.${service.key}.title`)}
/>
</div>
);

if (service.key !== 'flightDelay') return card;

return (
<div
key={service.key}
data-testid="diaspora-ribbon"
className="col-span-1 md:col-span-1"
>
{card}
</div>
);
})}
</div>
</section>

<div className="hidden min-[380px]:block md:hidden">
<NextStepCard compact nextStep={nextStep} t={t} />
</div>

<div
data-testid="member-upsell-banner"
className="hidden pt-0.5 min-[380px]:block md:block"
>
<PrimaryActionPanel locale={locale} t={t} />
</div>

<div className="hidden space-y-4 md:block">
<ActiveCaseSummary activeCases={activeCases} locale={locale} t={t} />
<DocumentVaultSummary
documentsCount={documentsCount}
hasActiveCases={activeCases.length > 0}
locale={locale}
t={t}
/>
<TrustStrip locale={locale} t={t} />
</div>
</div>
</div>
{/* prettier-ignore */}
<MobileBottomNav labels={{ cases: t('bottomNav.cases'), documents: t('bottomNav.documents'), help: t('bottomNav.help'), home: t('bottomNav.home'), label: t('bottomNav.label'), more: t('bottomNav.more') }} locale={locale} />
</main>
);
}

// prettier-ignore
function MemberTopBar({ isActive, locale, t }: Readonly<{ isActive: boolean; locale: string; t: DashboardTranslator }>) {
  const brand = t('header.brand');
  const mobileBrand = brand.split(' ')[0] ?? brand;

  // prettier-ignore
return (
<header
className="flex min-h-14 items-center justify-between gap-3 bg-transparent px-1 py-1 md:min-h-16 md:rounded-[1.6rem]"
data-testid="member-app-header"
>
<div className="flex min-w-0 items-center gap-2">
<span
aria-label={t('header.logoAlt')}
role="img"
className="h-9 w-9 shrink-0 rounded-2xl bg-cover bg-center shadow-sm shadow-emerald-900/10 md:h-11 md:w-11"
style={{ backgroundImage: 'url(/icon-192.png)' }}
/>
<div className="min-w-0">
<p className="truncate text-[1.1rem] font-bold uppercase tracking-wide leading-none text-[#0e5c2b] sm:text-xl">
<span className="md:hidden">{mobileBrand}</span>
<span className="hidden md:inline">{brand}</span>
</p>
<p className="mt-[3px] truncate text-[0.65rem] font-semibold leading-none text-slate-600">
{t('header.tagline')}
</p>
</div>
</div>
<div className="flex shrink-0 items-center gap-2">
<span className="hidden rounded-full border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 shadow-sm sm:inline-flex">
{isActive ? t('welcome.active') : t('welcome.inactive')}
</span>
<a
href={`/${locale}/member/settings#notifications`}
className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-slate-800 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 focus-visible:ring-offset-2 md:h-11 md:w-11"
aria-label={t('header.notifications')}
>
<Bell className="h-5 w-5" aria-hidden="true" />
</a>
<a
href={`/${locale}/member/settings#profile`}
className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-slate-800 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 focus-visible:ring-offset-2 md:h-11 md:w-11 md:hidden"
aria-label={t('header.profile')}
>
<UserRound className="h-5 w-5" aria-hidden="true" />
</a>
</div>
</header>
);
}
