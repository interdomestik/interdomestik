import { Link } from '@/i18n/routing';
import {
  BadgePercent,
  Car,
  ChevronDown,
  FileHeart,
  Files,
  Gavel,
  LifeBuoy,
  Scale,
  ScrollText,
  ShieldPlus,
  Wrench,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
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

export function PublicHomeBenefits() {
  const t = useTranslations('nav.publicHome.benefits');
  const free = useTranslations('hero.story.free');

  return (
    <section className={styles.benefits} aria-labelledby="home-benefits-title">
      <h2 id="home-benefits-title">{t('title')}</h2>
      <fieldset className={styles.filters}>
        <legend className="sr-only">{t('filterLabel')}</legend>
        {(['all', ...GROUPS.map(group => group.id)] as const).map(filter => (
          <label key={filter} className={styles.filter}>
            <input
              className="sr-only"
              type="radio"
              name="benefits-filter"
              value={filter}
              defaultChecked={filter === 'all'}
            />
            <span>{t(filter)}</span>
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
                  <Icon className={styles.icon} size={22} aria-hidden="true" />
                  <span>
                    <small className="block text-xs text-muted-foreground">
                      {service.toUpperCase()}
                    </small>
                    {t(`services.${service}.title`)}
                  </span>
                  <ChevronDown className={styles.chevron} size={18} aria-hidden="true" />
                </summary>
                <div className={styles.detail}>
                  <p>{t(`services.${service}.description`)}</p>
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
