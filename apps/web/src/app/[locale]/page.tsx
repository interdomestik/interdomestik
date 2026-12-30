import { BASE_NAMESPACES, HOME_NAMESPACES, pickMessages } from '@/i18n/messages';
import { evaluateNeutralOtpHost } from '@/app/api/auth/[...all]/neutral-otp-boundary';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { resolvePublicAdmission } from '@/lib/tenant/public-admission-tenant';
import { readPublicOffer } from '@/lib/tenant/public-offer';
import { resolveDefaultPublicTenantId } from '@/lib/tenant/tenant-hosts';

// Vercel Best Practice: Direct Imports (bundle-barrel-imports)
// Avoid barrel files for heavy landing page components to improve tree-shaking
import { Footer } from './components/home/footer';
import { Header } from './components/home/header';
import { HomePageRuntime } from './components/home/home-page-runtime';
import { HomeStory } from './components/home/home-story';
import { PublicHomeScope } from './components/home/public-home-sales';
import { PublicMobileNav } from './components/home/public-mobile-nav';
export { generateLocaleStaticParams as generateStaticParams } from '@/app/_locale-static-params';

export const instant = false;

type Props = {
  params: Promise<{ locale: string }>;
};

function resolveNeutralOtpHost(): string | null {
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

export default async function HomePage({ params }: Props) {
  await connection();
  const { locale } = await params;
  setRequestLocale(locale);
  const admission = resolvePublicAdmission(await headers());
  const { intakeOpen: publicIntakeOpen, salesOpen } = await readPublicOffer(
    admission?.tenantId ?? null
  );
  // The shared door belongs to no country, so there the language decides the contact.
  const countryTenantId = admission?.kind === 'country' ? admission.tenantId : null;
  const defaultPublicTenantId = resolveDefaultPublicTenantId();
  const neutralOtpHost = resolveNeutralOtpHost();

  const allMessages = await getMessages({ locale });
  const { nav } = allMessages;
  const messages = {
    ...pickMessages(allMessages, BASE_NAMESPACES),
    ...pickMessages(allMessages, HOME_NAMESPACES),
  };

  return (
    <NextIntlClientProvider messages={messages} locale={locale}>
      <main
        className="min-h-screen"
        data-testid="landing-page-ready"
        data-experiment="home-funnel"
        data-variant="hero_v2"
      >
        <div data-testid="page-ready" className="sr-only" aria-hidden="true" />
        <Header />
        <PublicHomeScope salesOpen={salesOpen}>
          <HomePageRuntime
            countryTenantId={countryTenantId}
            defaultPublicTenantId={defaultPublicTenantId}
            locale={locale}
            neutralOtpHost={neutralOtpHost}
            publicIntakeOpen={publicIntakeOpen}
            salesOpen={salesOpen}
            story={<HomeStory salesOpen={salesOpen} />}
            uiV2Enabled={true}
          />
        </PublicHomeScope>
        <Footer tenantId={countryTenantId} />
        <Suspense fallback={null}>
          <PublicMobileNav labels={{ ...nav.publicHome.bottomNav, services: nav.services }} />
        </Suspense>
      </main>
    </NextIntlClientProvider>
  );
}
