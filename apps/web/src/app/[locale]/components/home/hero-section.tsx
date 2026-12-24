import { getPathname, routing } from '@/i18n/routing';
import { MEMBERSHIP_STORY_ID, PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { ArrowRight, Car, ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { HOME_ANCHORS } from './home-anchors';
import { PublicEntryActions } from './public-entry-actions';
import { PublicOfferCard } from './public-offer-card';

type HeroSectionProps = Readonly<{
  locale?: string;
  primaryHref?: string;
  publicIntakeOpen: boolean;
  secondaryHref?: string;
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

const actionClassName =
  'rounded-xl border border-[hsl(var(--border-strong))] text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline';

/** Who we are before anything about an emergency; a shortcut for the person who has one. */
function PublicIntro() {
  const t = useTranslations('hero.publicEntry');
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0">
          <a
            href={`#${MEMBERSHIP_STORY_ID}`}
            className="hidden min-h-11 items-center rounded-md text-[0.95rem] font-[700] text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring min-[900px]:inline-flex"
          >
            {t('eyebrow')}
          </a>
          <h1
            id="public-entry-title"
            className="!text-[clamp(1.875rem,1.5rem+1.5vw,2.625rem)] [overflow-wrap:anywhere]"
          >
            {t('title')} <span className="text-primary">{t('titleAccent')}</span>
          </h1>
          <p className="mt-2 max-w-xl text-muted-foreground sm:text-lg">{t('subtitle')}</p>
        </div>
        <a
          href={`#${MEMBERSHIP_STORY_ID}`}
          className={`hidden min-h-12 items-center gap-3 px-5 py-3 font-[650] min-[900px]:inline-flex ${actionClassName}`}
        >
          {t('membershipLink')}
          <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0" />
        </a>
      </div>
      <a
        data-testid="public-entry-after-shortcut"
        href={`#${HOME_ANCHORS.afterAccident}`}
        className="flex min-h-14 items-center gap-[12px] rounded-2xl border border-border px-[14px] py-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring min-[900px]:hidden"
      >
        <Car aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block font-[650] leading-snug">{t('after.title')}</span>
          <span className="block text-sm text-muted-foreground">{t('after.shortcut')}</span>
        </span>
        <ChevronDown aria-hidden="true" className="h-[20px] w-[20px] shrink-0 text-primary" />
      </a>
    </>
  );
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
}: HeroSectionProps) {
  const isMemberContinuation = primaryHref === '/member';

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
        <div className="mx-auto grid w-full max-w-[74rem] grid-cols-1 gap-y-3 px-[16px] pb-10 pt-4 [overflow-wrap:anywhere] sm:gap-y-5 sm:px-6 sm:pb-14 sm:pt-8">
          <PublicIntro />
          <PublicOfferCard />
          <PublicEntryActions publicIntakeOpen={publicIntakeOpen} />
        </div>
      )}
    </section>
  );
}
