'use client';

import { Link } from '@/i18n/routing';
import { PUBLIC_MEMBERSHIP_ENTRY_HREF } from '@/lib/public-membership-entry';
import { ArrowRight, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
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
  const salesOpen = useContext(PublicHomeSales);
  const plans = (
    <>
      <span>{t('plans')}</span>
      <ArrowRight size={22} aria-hidden="true" />
    </>
  );

  return (
    <div className={styles.frame} data-testid="public-home-view">
      <h1 id="public-entry-title" className={styles.title}>
        {t('title')}
      </h1>
      <div className={styles.columns}>
        <section className={`${styles.panel} ${styles.intro}`} aria-labelledby="home-three-steps">
          <PublicHomeDrawing />
          <div className={styles.introBody}>
            <h2 id="home-three-steps">{t('stepsTitle')}</h2>
            <ol className={styles.steps}>
              {(['open', 'evidence', 'follow'] as const).map((step, index) => (
                <li key={step}>
                  <span className={styles.stepNumber} aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>{t(step)}</span>
                </li>
              ))}
            </ol>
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
              <PublicStepLink
                step="member"
                data-testid="public-home-plans"
                className={styles.plans}
              >
                {plans}
              </PublicStepLink>
            )}
          </div>
        </section>
        <div className={styles.side}>
          <section className={`${styles.panel} ${styles.incident}`} aria-labelledby="home-incident">
            <h2 id="home-incident">{t('incident')}</h2>
            <PublicEntryVehicleAction
              label={t('report')}
              closedHref={publicIntakeOpen ? undefined : closedSituationHref('vehicle')}
              prominent
            />
          </section>
          <section className={styles.panel} aria-labelledby="home-examples">
            <h2 id="home-examples">{t('examples')}</h2>
            <p className={styles.sample}>{t('damage')}</p>
          </section>
          <HomeDisclosure label={t('review')} icon={Search} summaryTestId="public-home-review">
            <p id="home-review" className="scroll-mt-24">
              {t('reviewBody')}
            </p>
          </HomeDisclosure>
        </div>
      </div>
    </div>
  );
}
