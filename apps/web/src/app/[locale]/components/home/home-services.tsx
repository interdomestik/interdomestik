import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { PublicStepLink } from './public-step';

const GROUPS = [
  { group: 'assist', items: ['guide', 'injuryDocs', 'disability', 'now'] },
  { group: 'further', items: ['expert', 'terms', 'court', 'lawyer'] },
] as const;

const OUTSIDE_PILOT = {
  injuryDocs: 's03',
  disability: 's05',
  expert: 's07',
  terms: 's08',
  court: 's09',
  lawyer: 's10',
} as const;

function LegalBasis() {
  const t = useTranslations('hero.story.services.legal');
  return (
    <article
      data-testid="home-legal-basis"
      className="mt-5 grid grid-cols-1 gap-4 rounded-[1.25rem] border border-border p-[16px] sm:p-6 min-[900px]:grid-cols-2 min-[900px]:gap-12"
    >
      <div className="min-w-0 space-y-2">
        <h3 className="!text-[1.5rem]">{t('title')}</h3>
        <p>{t('body')}</p>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-3">
        <ul className="space-y-1">
          {(['facts', 'missing', 'next'] as const).map(point => (
            <li key={point} className="flex gap-[10px]">
              <Check aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-success" />
              <span className="min-w-0">{t(`points.${point}`)}</span>
            </li>
          ))}
        </ul>
        <p className="type-small">{t('limit')}</p>
        <PublicStepLink
          step="legal"
          className="inline-flex min-h-12 items-center gap-3 rounded-xl bg-primary-soft px-5 py-3 font-[650] text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:border forced-colors:focus-visible:outline"
        >
          <span className="min-w-0">{t('action')}</span>
          <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
        </PublicStepLink>
      </div>
    </article>
  );
}

/**
 * The services after the free first look: the legal basis first, the others closed until asked.
 * No service names who pays for it; only the free guidance, which is decided, says so.
 */
export function HomeServices() {
  const t = useTranslations('hero.story');
  const benefits = useTranslations('nav.publicHome.benefits');
  return (
    <section aria-labelledby="home-services-title" data-testid="home-services" className="min-w-0">
      <div data-slot="public-section-head">
        <h2 id="home-services-title">{t('services.title')}</h2>
        <p>{t('services.lead')}</p>
      </div>
      <LegalBasis />
      <div className="mt-8 grid grid-cols-1 items-start gap-8 min-[900px]:grid-cols-2 min-[900px]:gap-12">
        {GROUPS.map(({ group, items }) => (
          <div key={group} className="min-w-0">
            <h3>{t(`services.${group}.title`)}</h3>
            <div className="mt-2 divide-y divide-border border-y border-border">
              {items.map(item => {
                const outsidePilot = item !== 'guide' && item !== 'now';
                const description = outsidePilot
                  ? benefits(`services.${OUTSIDE_PILOT[item]}.description`)
                  : t(`services.${group}.items.${item}.text`);
                return (
                  <details key={item} className="group">
                    {/* One height for every row, with or without a second line. */}
                    <summary className="flex !min-h-[4rem] cursor-pointer list-none items-center gap-3 rounded-lg py-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring forced-colors:focus-visible:outline [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 flex-1">
                        <span className="block font-[640] leading-snug">
                          {t(`services.${group}.items.${item}.name`)}
                        </span>
                        {item === 'now' ? (
                          <span className="block text-sm text-muted-foreground">
                            {t('free.title')}
                          </span>
                        ) : null}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className="h-5 w-5 shrink-0 text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none"
                      />
                    </summary>
                    <p className="max-w-[70ch] pb-4 text-muted-foreground">
                      {description}
                      {outsidePilot ? ` ${benefits('outsideLimit')}` : null}
                    </p>
                  </details>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
