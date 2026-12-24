import { getMessages } from 'next-intl/server';
import { NextIntlClientProvider } from 'next-intl';
import { headers } from 'next/headers';
import { Suspense, type ReactNode } from 'react';
import { pickMessages } from '@/i18n/messages';
import { resolvePublicAdmission } from '@/lib/tenant/public-admission-tenant';
import { Footer } from './home/footer';
import { Header } from './home/header';

/** The contacts of the country of the host, as on the home. */
async function CountryFooter() {
  const admission = resolvePublicAdmission(await headers());
  return <Footer tenantId={admission?.kind === 'country' ? admission.tenantId : null} />;
}

/** The header and footer of the public home around every other public page. */
export async function PublicFrame({
  children,
  locale,
}: Readonly<{ children: ReactNode; locale: string }>) {
  const messages = pickMessages(await getMessages({ locale }), ['nav']);
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <NextIntlClientProvider messages={messages} locale={locale}>
        <Header keepsPage />
      </NextIntlClientProvider>
      {/* Whatever takes the focus stops below the sticky header, which may have two rows. */}
      <div className="flex-1 [&_:is(a,button,input,select,textarea,summary)]:scroll-mt-32">
        {children}
      </div>
      {/* The page stays prerendered: only the contacts wait for the host of the request. */}
      <Suspense fallback={<Footer />}>
        <CountryFooter />
      </Suspense>
    </div>
  );
}
