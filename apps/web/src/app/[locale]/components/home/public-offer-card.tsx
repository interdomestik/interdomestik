import { ArrowRight, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { PublicStepLink } from './public-step';

/** The existing office contact for questions about an insurer’s assessment. */
export function PublicOfferCard() {
  const t = useTranslations('hero.publicEntry.offer');
  return (
    <article
      data-testid="public-offer"
      aria-labelledby="public-offer-title"
      className="flex min-w-0 flex-col overflow-hidden rounded-[1.375rem] bg-brand-deep text-white forced-colors:border"
    >
      <div className="flex min-w-0 flex-col items-start gap-3 p-[16px] sm:p-6 lg:p-8">
        <p className="text-[0.95rem] font-[650] text-brand-mint">{t('kicker')}</p>
        <h2
          id="public-offer-title"
          className="!text-[min(1.75rem,9vw)] !leading-tight !text-white scroll-mt-24 [overflow-wrap:anywhere]"
        >
          {t('title')}
        </h2>
        <p className="font-[620] leading-snug sm:text-lg">{t('body')}</p>
        <ul className="order-2 space-y-1 min-[900px]:order-none">
          {(['free', 'written', 'members'] as const).map(point => (
            <li key={point} className="flex gap-[10px]">
              <Check aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-brand-mint" />
              <span className="min-w-0">{t(`points.${point}`)}</span>
            </li>
          ))}
        </ul>
        <PublicStepLink
          step="offer"
          data-testid="public-offer-action"
          className="order-1 flex min-h-[3.25rem] w-full items-center justify-between gap-[12px] rounded-xl bg-brand-mint px-[16px] py-3 font-[650] leading-snug text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-deep forced-colors:border forced-colors:focus-visible:outline sm:w-fit min-[900px]:order-none"
        >
          <span className="min-w-0">{t('action')}</span>
          <ArrowRight
            aria-hidden="true"
            className="h-[20px] w-[20px] shrink-0 transition-transform motion-reduce:transition-none"
          />
        </PublicStepLink>
        <div className="order-3 space-y-1 text-sm text-white/90 min-[900px]:order-none">
          <p>{t('warning')}</p>
          <p>{t('limit')}</p>
        </div>
      </div>
    </article>
  );
}
