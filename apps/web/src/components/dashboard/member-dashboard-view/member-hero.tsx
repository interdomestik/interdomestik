import { formatPublicPlanPrice } from '@/lib/public-plans';
import { Car, ChevronRight } from 'lucide-react';
import type { MemberHomeHeroModel } from './hero-resolver';
import type { DashboardTranslator } from './types';

export function MemberHero({
  draftManagerHref,
  draftManagerLabel,
  hero,
  isActive,
  locale,
  t,
}: Readonly<{
  draftManagerHref: string | null;
  draftManagerLabel: string;
  hero: MemberHomeHeroModel;
  isActive: boolean;
  locale: string;
  t: DashboardTranslator;
}>) {
  const ctaKey = hero.ctaKey ?? `${hero.copyKey}.cta`;
  const ctaText = t(ctaKey, hero.translationValues);
  const ariaLabel = hero.ariaLabelKey ? t(hero.ariaLabelKey, hero.translationValues) : undefined;
  const entry = draftManagerHref ? (
    <a
      data-testid="member-draft-continuation"
      href={draftManagerHref}
      className="flex min-h-12 w-full items-center justify-center rounded-[1.1rem] border border-[#0e5c2b] bg-white px-5 py-3 text-sm font-extrabold text-[#0e5c2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 focus-visible:ring-offset-2"
    >
      {draftManagerLabel}
    </a>
  ) : null;

  return (
    <section
      aria-labelledby="dashboard-heading"
      className="px-1 pb-3 pt-3 md:px-0 md:pb-8 md:pt-6"
      data-hero-state={hero.state}
      data-testid="member-welcome-status"
    >
      <div>
        <span
          className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-emerald-900/15 bg-white/70 px-3 py-1.5 text-[0.55rem] font-extrabold uppercase tracking-widest text-[#0e5c2b] shadow-sm shadow-emerald-900/5 md:min-h-10 md:px-3 md:py-2 md:text-xs"
          data-testid="member-home-hero-state"
        >
          <Car className="h-3 w-3" aria-hidden="true" />
          <span className="truncate">{t(`${hero.copyKey}.kicker`)}</span>
          <span className="sr-only">{isActive ? t('welcome.active') : t('welcome.inactive')}</span>
        </span>
        <h1
          id="dashboard-heading"
          data-testid="dashboard-heading"
          className="mt-3 max-w-[21rem] text-[1.42rem] font-extrabold leading-[1.08] tracking-tight text-slate-900 min-[390px]:text-[1.58rem] md:mt-5 md:max-w-3xl md:text-4xl"
        >
          {t(`${hero.copyKey}.title`)}
          <span className="mt-1.5 block font-bold text-[#0e5c2b]">
            {t(`${hero.copyKey}.highlight`)}
          </span>
        </h1>
        <p className="mt-2 max-w-[22rem] text-[0.76rem] font-medium leading-snug text-slate-700 min-[390px]:text-[0.82rem] md:mt-4 md:max-w-2xl md:text-base md:leading-7">
          {t(`${hero.copyKey}.body`)}
        </p>

        <div
          className="mt-3 grid max-w-[22rem] grid-cols-2 gap-2 md:mt-5 md:max-w-xl md:gap-3"
          data-testid="member-hero-value-row"
        >
          <div className="rounded-2xl border border-emerald-900/10 bg-white/80 p-3 shadow-sm shadow-emerald-900/5">
            <p className="text-[0.58rem] font-extrabold uppercase tracking-widest text-slate-500 md:text-xs">
              {t(`${hero.copyKey}.valueLabel`)}
            </p>
            <p className="mt-1 text-sm font-extrabold leading-tight text-slate-950 md:text-lg">
              {t(`${hero.copyKey}.value`, { price: formatPublicPlanPrice('standard', locale) })}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-900/10 bg-white/80 p-3 shadow-sm shadow-emerald-900/5">
            <p className="text-[0.58rem] font-extrabold uppercase tracking-widest text-slate-500 md:text-xs">
              {t('heroResolver.nextActionLabel')}
            </p>
            <p className="mt-1 text-sm font-extrabold leading-tight text-slate-950 md:text-lg">
              {ctaText}
            </p>
          </div>
        </div>

        <div
          className="mt-3 flex max-w-[22rem] flex-col gap-2.5 md:mt-5 md:max-w-sm"
          data-testid="member-primary-actions"
        >
          <a
            data-testid={hero.primaryTestId}
            href={hero.href}
            aria-label={ariaLabel}
            className="flex min-h-14 w-full items-center justify-between rounded-[1.1rem] bg-[#0e5c2b] px-5 py-3 text-white shadow-lg shadow-emerald-900/20 transition-all hover:bg-[#09421f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 focus-visible:ring-offset-2 active:scale-[0.98] active:opacity-90 md:min-h-16 md:px-5 md:py-4"
          >
            <span className="flex min-w-0 items-center">
              <span className="truncate text-sm font-extrabold leading-tight md:text-base">
                {ctaText}
              </span>
            </span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </a>
          {entry}
        </div>
      </div>
    </section>
  );
}
