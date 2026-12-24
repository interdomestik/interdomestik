import { isStrictI18n } from '@/i18n/error-handling';
import { AxeProvider } from '@/components/accessibility/axe-provider';
import { AnalyticsScripts } from '@/components/analytics/analytics-scripts';
import { PwaRegistrar } from '@/components/pwa-registrar';

import { ReferralTracker } from '@/components/analytics/referral-tracker';
import { CookieConsentBanner } from '@/components/privacy/cookie-consent-banner';
import { PostHogProvider } from '@/components/providers/posthog-provider';
import { QueryProvider } from '@/components/providers/query-provider';
import { BASE_NAMESPACES, loadAllMessages, pickMessages } from '@/i18n/messages';
import { routing } from '@/i18n/routing';
import { isCspNonceActive } from '@/lib/security/csp-nonce';
import '@interdomestik/ui/globals.css';
import '../fonts/onest.css';
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { LocalizedToaster } from '@/components/localized-toaster';

// Geist covers Latin Extended and Cyrillic for both UI text and headings.
const geistSans = localFont({
  src: '../fonts/geist-sans-variable.woff2',
  weight: '100 900',
  variable: '--font-sans',
  display: 'swap',
});

const geistDisplay = localFont({
  src: '../fonts/geist-sans-variable.woff2',
  weight: '100 900',
  variable: '--font-display',
  display: 'swap',
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  // Guard against invalid locale segments (e.g. /index.html/metadata.json)
  // which can otherwise cause dynamic import failures.
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    return {
      title: {
        default: 'Interdomestik',
        template: `%s | Interdomestik`,
      },
      description: 'Consumer Protection Platform',
      keywords: ['consumer protection', 'claims', 'disputes', 'balkans', 'kosovo', 'albania'],
      authors: [{ name: 'Interdomestik' }],
      openGraph: {
        type: 'website',
        locale: 'en_US',
        siteName: 'Interdomestik',
      },
    };
  }

  const messages = (await import(`@/messages/${locale}/metadata.json`)).default;

  return {
    title: {
      default: messages.metadata?.title || 'Interdomestik',
      template: `%s | Interdomestik`,
    },
    description: messages.metadata?.description || 'Consumer Protection Platform',
    keywords: ['consumer protection', 'claims', 'disputes', 'balkans', 'kosovo', 'albania'],
    authors: [{ name: 'Interdomestik' }],
    openGraph: {
      type: 'website',
      locale: locale === 'sq' ? 'sq_AL' : 'en_US',
      siteName: 'Interdomestik',
    },
  };
}

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export default async function RootLayout({ children, params }: Props) {
  const { locale } = await params;
  const enableDevtoolsScript = process.env.NEXT_PUBLIC_ENABLE_REACT_DEVTOOLS === 'true';
  const enableAxe = process.env.NEXT_PUBLIC_ENABLE_AXE === 'true';
  const hideNextDevToolsBadge = process.env.NODE_ENV === 'development';

  // Ensure that the incoming locale is valid
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound();
  }

  // Enable static rendering
  setRequestLocale(locale);

  // Fetch messages for the locale
  const nonceActive = isCspNonceActive();
  const allMessages = nonceActive
    ? await getMessages({ locale })
    : await loadAllMessages(locale, { strict: isStrictI18n() });
  const messages = pickMessages(allMessages, BASE_NAMESPACES);
  let cspNonce: string | null = null;
  if (nonceActive) {
    await connection();
    cspNonce = (await headers()).get('x-nonce');
  }

  return (
    <html lang={locale} suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistDisplay.variable} antialiased`}
        suppressHydrationWarning
      >
        <div
          data-testid="page-ready"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: 1,
            height: 1,
            opacity: 0.01,
            pointerEvents: 'none',
            zIndex: -1,
          }}
        />
        {cspNonce ? <script data-csp-nonce-probe="" nonce={cspNonce} /> : null}
        {process.env.NODE_ENV === 'development' && enableDevtoolsScript && (
          <script src="http://localhost:8097" async></script>
        )}
        {hideNextDevToolsBadge ? (
          <style>
            {`
              nextjs-portal,
              button[aria-label="Open Next.js Dev Tools"],
              button[aria-label="Open issues overlay"],
              button[aria-label="Collapse issues badge"] {
                display: none !important;
              }
            `}
          </style>
        ) : null}
        <PostHogProvider>
          <NextIntlClientProvider messages={messages} locale={locale}>
            <QueryProvider>
              {children}
              <LocalizedToaster />
              {enableAxe ? <AxeProvider /> : null}
              <ReferralTracker />
              <PwaRegistrar />
              <AnalyticsScripts nonce={cspNonce ?? undefined} />
              <CookieConsentBanner />
            </QueryProvider>
          </NextIntlClientProvider>
        </PostHogProvider>
      </body>
    </html>
  );
}

export { generateViewport } from '@/app/_segment-exports';
