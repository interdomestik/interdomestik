'use client';

import { Link } from '@/i18n/routing';
import { PUBLIC_MEMBERSHIP_ENTRY_HREF } from '@/lib/public-membership-entry';
import { ArrowRight, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatPublicPlanPrice, PUBLIC_PLANS } from '@/lib/public-plans';
import { useContext } from 'react';
import { closedSituationHref } from './closed-situation-guidance';
import { HomeDisclosure } from './home-disclosure';
import { PublicEntryVehicleAction } from './public-entry-vehicle-action';
import { PublicHomeDrawing } from './public-home-drawing';
import { PublicHomeSales } from './public-home-sales';
import styles from './public-home.module.css';
import { PublicStepLink } from './public-step';

export function PublicHomeView({ publicIntakeOpen }: Readonly<{ publicIntakeOpen: boolean }>) {
  const t = useTranslations('hero.publicHome');
  const pricing = useTranslations('pricing');
  const locale = useLocale();
  const salesOpen = useContext(PublicHomeSales);
  const plans = (
    <>
      <span>{t('plans')}</span>
      <ArrowRight size={22} aria-hidden="true" />
    </>
  );

  return (
    <div className={styles.frame} data-testid="public-home-view">
      <div className={`${styles.panel} ${styles.intro}`}>
        <div className={styles.introCopy}>
          <h1 id="public-entry-title" className={styles.title}>
            {t('title')}
          </h1>
          <p>{t('intro')}</p>
        </div>
        <PublicHomeDrawing />
        <div className={styles.introBody}>
          <div className={styles.offers}>
            <span>{t('freeGuidance')}</span>
            <strong>
              {t('annualPlan', {
                name: pricing(PUBLIC_PLANS.standard.nameKey),
                price: formatPublicPlanPrice('standard', locale),
              })}
            </strong>
          </div>
          {salesOpen ? (
            <Link
              href={PUBLIC_MEMBERSHIP_ENTRY_HREF}
              prefetch={false}
              data-testid="public-home-plans"
              className={styles.plans}
            >
              {plans}
            </Link>
          ) : (
            <PublicStepLink step="member" data-testid="public-home-plans" className={styles.plans}>
              {plans}
            </PublicStepLink>
          )}
        </div>
      </div>
      <PublicEntryVehicleAction
        label={t('report')}
        closedHref={publicIntakeOpen ? undefined : closedSituationHref('vehicle')}
        prominent
      />
      <section
        className={`${styles.panel} ${styles.stepsPanel}`}
        aria-labelledby="home-three-steps"
      >
        <h2 id="home-three-steps">{t('stepsTitle')}</h2>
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
      </section>
      <HomeDisclosure label={t('review')} icon={Search} summaryTestId="public-home-review">
        <p id="home-review" className="scroll-mt-24">
          {t('reviewBody')}
        </p>
      </HomeDisclosure>
    </div>
  );
}
