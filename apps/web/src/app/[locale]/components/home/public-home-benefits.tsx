import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { ChevronRight } from 'lucide-react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import s01 from './photos/s01.webp';
import s02 from './photos/s02.webp';
import s03 from './photos/s03.webp';
import s04 from './photos/s04.webp';
import s05 from './photos/s05.webp';
import s06 from './photos/s06.webp';
import s07 from './photos/s07.webp';
import s08 from './photos/s08.webp';
import s09 from './photos/s09.webp';
import s10 from './photos/s10.webp';
import styles from './public-home-benefits.module.css';

const GROUPS = [
  { id: 'pilot', services: ['s06'] },
  { id: 'information', services: ['s04', 's01', 's02'] },
  { id: 'outside', services: ['s03', 's05', 's07', 's08', 's09', 's10'] },
] as const;

const PHOTOS = { s01, s02, s03, s04, s05, s06, s07, s08, s09, s10 };

const PHOTO_SIZES = {
  s01: { width: 480, height: 219 },
  s02: { width: 480, height: 219 },
  s03: { width: 480, height: 219 },
  s04: { width: 760, height: 346 },
  s05: { width: 480, height: 219 },
  s06: { width: 480, height: 224 },
  s07: { width: 480, height: 219 },
  s08: { width: 480, height: 219 },
  s09: { width: 480, height: 219 },
  s10: { width: 480, height: 219 },
} as const;

const FILTERS = [
  { id: 'all', count: GROUPS.reduce((total, group) => total + group.services.length, 0) },
  ...GROUPS.map(group => ({ id: group.id, count: group.services.length })),
] as const;

export function PublicHomeBenefits() {
  const t = useTranslations('nav.publicHome.benefits');
  const free = useTranslations('hero.story.free');
  const locale = useLocale();

  return (
    <section className={styles.benefits} aria-labelledby="home-benefits-title">
      <h2 id="home-benefits-title">{t('title')}</h2>
      <fieldset className={styles.filters}>
        <legend className="sr-only">{t('filterLabel')}</legend>
        {FILTERS.map(({ id, count }) => (
          <label key={id} className={styles.filter}>
            <input
              className="sr-only"
              type="radio"
              name="benefits-filter"
              value={id}
              defaultChecked={id === 'all'}
            />
            <span>
              {t(id)} · {formatNumber(count, locale)}
            </span>
          </label>
        ))}
      </fieldset>
      {GROUPS.map(({ id, services }) => (
        <section
          key={id}
          data-benefit-group={id}
          aria-labelledby={`home-benefits-${id}`}
          className={styles.group}
        >
          <h3 id={`home-benefits-${id}`}>{t(id)}</h3>
          <p id={`home-benefits-${id}-limit`}>{t(`${id}Limit`)}</p>
          <div className={styles.list}>
            {services.map(service => (
              <details key={service} id={`benefit-${service}`} className={styles.benefit}>
                <summary aria-describedby={`home-benefits-${id}-limit`}>
                  <span className={styles.media}>
                    <Image
                      src={PHOTOS[service]}
                      alt={t(`services.${service}.alt`)}
                      {...PHOTO_SIZES[service]}
                      loading="lazy"
                      unoptimized
                    />
                  </span>
                  <span className={styles.summaryCopy}>
                    <small className={styles.kind}>
                      {service.toUpperCase()} · {t(id === 'pilot' ? 'free' : id)}
                    </small>
                    <strong>{t(`services.${service}.title`)}</strong>
                    <span className={styles.description}>
                      {service === 's04'
                        ? t('services.s04.summary')
                        : t(`services.${service}.description`)}
                    </span>
                  </span>
                  <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />
                </summary>
                <div className={styles.detail}>
                  <p>{service === 's04' ? t('services.s04.description') : t(`${id}Limit`)}</p>
                  {service === 's06' ? <Link href="/help-now">{free('action')}</Link> : null}
                </div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}
