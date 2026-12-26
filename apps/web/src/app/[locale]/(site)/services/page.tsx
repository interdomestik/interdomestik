import { buildCoverageMatrixProps } from '@/components/commercial/coverage-matrix-content';
import { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
export { generateLocaleStaticParams as generateStaticParams } from '@/app/_locale-static-params';

import { OfficeCall, OfficeWhatsapp } from './_office-actions';
import { ServicesPageSections } from './_sections';

interface ServicesPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: ServicesPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'servicesPage.meta' });

  return {
    title: t('title'),
    description: t('description'),
  };
}

export default async function ServicesPage({ params }: ServicesPageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'servicesPage' });
  const hero = await getTranslations({ locale, namespace: 'hero' });
  const coverageMatrix = await getTranslations({ locale, namespace: 'coverageMatrix' });

  return (
    <ServicesPageSections
      t={t}
      ctaPrimaryLabel={hero('callNow')}
      callAction={
        <Suspense fallback={null}>
          <OfficeCall label={t('cta.secondary')} locale={locale} />
        </Suspense>
      }
      whatsappAction={
        <Suspense fallback={null}>
          <OfficeWhatsapp label="WhatsApp" locale={locale} />
        </Suspense>
      }
      coverageMatrix={buildCoverageMatrixProps(coverageMatrix, 'services-coverage-matrix')}
    />
  );
}
