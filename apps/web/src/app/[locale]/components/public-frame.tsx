import { getMessages } from 'next-intl/server';
import { NextIntlClientProvider } from 'next-intl';
import { Suspense, type ReactNode } from 'react';
import { pickMessages } from '@/i18n/messages';
import { readPublicContactCountry } from '@/lib/public-contact-country';
import { Footer } from './home/footer';
import { Header } from './home/header';
import { PublicMobileNav } from './home/public-mobile-nav';

/** The contacts of the country of the host, as on the home. */
async function CountryFooter() {
  return <Footer tenantId={await readPublicContactCountry()} />;
}

/** Exactly what the header says: its own texts and the two answers to a language that was not saved. */
function pickHeaderMessages(messages: Awaited<ReturnType<typeof getMessages>>) {
  const { localeSaveError, localeSwitchUnsaved } = messages.common;
  return { ...pickMessages(messages, ['nav']), common: { localeSaveError, localeSwitchUnsaved } };
}

/** The header and footer of the public home around every other public page. */
export async function PublicFrame({
  children,
  locale,
}: Readonly<{ children: ReactNode; locale: string }>) {
  const allMessages = await getMessages({ locale });
  const messages = pickHeaderMessages(allMessages);
  const { nav } = allMessages;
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
      <Suspense fallback={<Footer countryPending />}>
        <CountryFooter />
      </Suspense>
      <Suspense fallback={null}>
        <PublicMobileNav labels={{ ...nav.publicHome.bottomNav, services: nav.services }} />
      </Suspense>
    </div>
  );
}
