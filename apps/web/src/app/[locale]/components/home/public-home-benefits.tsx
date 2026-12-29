import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import {
  BadgePercent,
  Car,
  ChevronRight,
  FileHeart,
  Files,
  Gavel,
  LifeBuoy,
  Scale,
  ScrollText,
  ShieldPlus,
  Wrench,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import styles from './public-home-benefits.module.css';

const GROUPS = [
  { id: 'pilot', services: [{ id: 's06', icon: LifeBuoy }] },
  {
    id: 'information',
    services: [
      { id: 's04', icon: Car },
      { id: 's01', icon: Scale },
      { id: 's02', icon: ScrollText },
    ],
  },
  {
    id: 'outside',
    services: [
      { id: 's03', icon: FileHeart },
      { id: 's05', icon: ShieldPlus },
      { id: 's07', icon: Wrench },
      { id: 's08', icon: BadgePercent },
      { id: 's09', icon: Gavel },
      { id: 's10', icon: Files },
    ],
  },
] as const;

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
            {services.map(({ id: service, icon: Icon }) => (
              <details key={service} id={`benefit-${service}`} className={styles.benefit}>
                <summary aria-describedby={`home-benefits-${id}-limit`}>
                  <span className={styles.media}>
                    <Icon size={24} aria-hidden="true" />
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
