'use client';

import { Link } from '@/i18n/routing';
import { PUBLIC_MEMBERSHIP_ENTRY_HREF } from '@/lib/public-membership-entry';
import { formatPublicPlanPrice, PUBLIC_PLANS } from '@/lib/public-plans';
import { ChevronRight, Search, TriangleAlert } from 'lucide-react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { HomeDisclosure } from './home-disclosure';
import { PublicHomeBenefits } from './public-home-benefits';
import { PublicHomeEntries } from './public-home-entries';
import styles from './public-home.module.css';

export function PublicHomeView() {
  const t = useTranslations('hero.publicHome');
  const pricing = useTranslations('pricing');
  const locale = useLocale();

  return (
    <div className={styles.frame} data-testid="public-home-view">
      <div className={styles.panel} data-testid="public-home-intro">
        <div className={styles.intro}>
          <div className={styles.introCopy}>
            <h1 id="public-entry-title" className={styles.title}>
              {t('title')}
            </h1>
            <p>{t('intro')}</p>
          </div>
          <div className={styles.heroMedia}>
            <Image
              src="/home/s04.webp"
              alt=""
              width={760}
              height={346}
              loading="eager"
              unoptimized
            />
          </div>
        </div>
        <div className={styles.introBody}>
          <PublicHomeEntries />
          <div className={styles.offers}>
            <strong data-testid="public-home-price">
              {t('annualPlan', {
                name: pricing(PUBLIC_PLANS.standard.nameKey),
                price: formatPublicPlanPrice('standard', locale),
              })}
            </strong>
            <p>{t('assistance')}</p>
          </div>
          <Link
            href={PUBLIC_MEMBERSHIP_ENTRY_HREF}
            prefetch={false}
            data-testid="public-home-plans"
            className={styles.plans}
          >
            {t('plans')}
          </Link>
        </div>
      </div>
      <Link
        href="/help-now"
        prefetch={false}
        data-testid="public-home-accident"
        className={styles.accident}
      >
        <TriangleAlert size={20} aria-hidden="true" />
        <span>{t('report')}</span>
        <ChevronRight size={20} aria-hidden="true" />
      </Link>
      <PublicHomeBenefits />
      <HomeDisclosure label={t('stepsTitle')} summaryTestId="public-home-steps">
        <ol className={styles.steps}>
          {(['open', 'evidence', 'follow'] as const).map((step, index) => (
            <li key={step}>
              <span className={styles.stepNumber} aria-hidden="true">
                {index + 1}
              </span>
              <div className={styles.stepCopy}>
                <strong>{t(step)}</strong>
                <span>{t(`${step}Hint`)}</span>
              </div>
            </li>
          ))}
        </ol>
      </HomeDisclosure>
      <HomeDisclosure label={t('review')} icon={Search} summaryTestId="public-home-review">
        <p id="home-review" className="scroll-mt-24">
          {t('reviewBody')}
        </p>
      </HomeDisclosure>
    </div>
  );
}
