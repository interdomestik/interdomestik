import { getPathname, routing } from '@/i18n/routing';
import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { getSupportContacts } from '@/lib/support-contacts';
import { ArrowRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { PublicEntryActions } from './public-entry-actions';

type HeroSectionProps = Readonly<{
  locale?: string;
  primaryHref?: string;
  publicIntakeOpen: boolean;
  secondaryHref?: string;
  tenantId?: string | null;
}>;

type RoutingLocale = (typeof routing.locales)[number];

function isRoutingLocale(locale: string | undefined): locale is RoutingLocale {
  return routing.locales.some(candidate => candidate === locale);
}

function resolveRoutingLocale(locale: string | undefined, activeLocale: string): RoutingLocale {
  if (isRoutingLocale(locale)) return locale;
  if (isRoutingLocale(activeLocale)) return activeLocale;
  return routing.defaultLocale;
}

/** Two-tone headline: the last word takes the action colour. The accessible name is unchanged. */
function PublicHeadline({ text }: Readonly<{ text: string }>) {
  const lastWord = text.lastIndexOf(' ') + 1;
  return (
    <>
      {text.slice(0, lastWord)}
      <span className="text-primary">{text.slice(lastWord)}</span>
    </>
  );
}

function MemberContinuation({
  locale,
  primaryHref,
  secondaryHref,
}: Pick<HeroSectionProps, 'locale' | 'primaryHref' | 'secondaryHref'>) {
  const t = useTranslations('hero.publicEntry');
  const activeLocale = useLocale();
  const routingLocale = resolveRoutingLocale(locale, activeLocale);
  const memberHref = getPathname({ href: primaryHref ?? '/member', locale: routingLocale });
  const secondaryDocumentHref = secondaryHref
    ? getPathname({ href: secondaryHref, locale: routingLocale })
    : null;

  return (
    <div className="mx-auto w-full max-w-[74rem] px-[16px] py-10 sm:px-6 sm:py-16">
      <p className="text-sm font-[700] uppercase tracking-[0.06em] text-primary">
        {t('memberEyebrow')}
      </p>
      <h1 id="public-entry-title" className="mt-2 max-w-4xl">
        <PublicHeadline text={t('memberTitle')} />
      </h1>
      <p className="mt-3 max-w-2xl text-muted-foreground sm:text-lg">{t('memberSubtitle')}</p>
      <div className="mt-8 flex flex-col gap-3 [overflow-wrap:anywhere] sm:flex-row sm:flex-wrap">
        {/* Document navigation keeps protected member entry aligned with the public account action. */}
        <a
          href={memberHref}
          className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-primary px-5 py-3 font-[650] text-primary-foreground transition-colors hover:bg-[hsl(var(--primary-hover))] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
        >
          {t('memberPrimary')}
          <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
        </a>
        {secondaryDocumentHref ? (
          <a
            href={secondaryDocumentHref}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[hsl(var(--info-border))] bg-primary-soft px-5 py-3 font-[650] text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
          >
            {t('memberSecondary')}
          </a>
        ) : null}
      </div>
    </div>
  );
}

export function HeroSection({
  locale,
  primaryHref = PUBLIC_FREE_START_ANCHOR_HREF,
  publicIntakeOpen,
  secondaryHref,
  tenantId,
}: HeroSectionProps) {
  const t = useTranslations('hero.publicEntry');
  const isMemberContinuation = primaryHref === '/member';
  const contacts = getSupportContacts({ locale, tenantId });

  return (
    <section
      aria-labelledby="public-entry-title"
      className="overflow-hidden bg-card"
      data-wp18-theme="public"
      data-testid="public-entry-hero"
    >
      {isMemberContinuation ? (
        <MemberContinuation
          locale={locale}
          primaryHref={primaryHref}
          secondaryHref={secondaryHref}
        />
      ) : (
        <div className="mx-auto grid w-full grid-cols-1 max-w-[74rem] gap-y-5 px-[16px] pb-10 pt-6 sm:gap-y-8 sm:px-6 sm:pb-14 sm:pt-10">
          <div className="min-w-0">
            <p className="text-sm font-[700] uppercase tracking-[0.06em] text-primary">
              {t('eyebrow')}
            </p>
            <h1 id="public-entry-title" className="mt-2">
              <PublicHeadline text={t('title')} />
            </h1>
            <p className="mt-3 max-w-2xl text-muted-foreground sm:text-lg">{t('subtitle')}</p>
          </div>
          <div className="min-w-0">
            <PublicEntryActions
              publicIntakeOpen={publicIntakeOpen}
              whatsappHref={contacts.whatsappHref}
            />
          </div>
        </div>
      )}
    </section>
  );
}
