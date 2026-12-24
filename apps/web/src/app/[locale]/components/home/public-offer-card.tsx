import { ArrowRight, Check } from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { PublicStepLink } from './public-step';
import vehicleDamagePhoto from './vehicle-damage.webp';

/** The first service of the home: a free first look at an insurer's offer. */
export function PublicOfferCard() {
  const t = useTranslations('hero.publicEntry.offer');
  return (
    <article
      data-testid="public-offer"
      aria-labelledby="public-offer-title"
      className="flex min-w-0 flex-col overflow-hidden rounded-[1.375rem] bg-brand-deep text-white forced-colors:border min-[900px]:grid min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]"
    >
      {/* The photo has its own column, so no shade lies over the face. */}
      <span className="relative block h-[6.5rem] shrink-0 sm:h-[13rem] min-[900px]:order-last min-[900px]:h-auto">
        <Image
          alt=""
          className="object-cover object-[30%_22%] min-[900px]:object-[27%_50%]"
          fill
          priority
          sizes="(min-width: 1184px) 520px, (min-width: 900px) 45vw, 100vw"
          src={vehicleDamagePhoto}
        />
        <span className="absolute inset-0 bg-gradient-to-t from-brand-deep to-transparent to-20% min-[900px]:bg-gradient-to-r min-[900px]:to-15%" />
      </span>
      <div className="flex min-w-0 flex-col items-start gap-3 p-[16px] pt-2 sm:p-6 lg:p-8">
        <p className="text-[0.95rem] font-[650] text-brand-mint">{t('kicker')}</p>
        <h2
          id="public-offer-title"
          className="!text-[min(1.75rem,9vw)] !leading-tight !text-white [overflow-wrap:anywhere]"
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
        <div className="order-3 space-y-1 text-sm text-[#d5e3f5] min-[900px]:order-none">
          <p>{t('warning')}</p>
          <p>{t('limit')}</p>
        </div>
      </div>
    </article>
  );
}
