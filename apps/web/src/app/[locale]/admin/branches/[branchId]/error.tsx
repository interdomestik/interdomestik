'use client';

/**
 * Branch Dashboard Error Boundary
 * Catches client-side errors and reports to Sentry
 */

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

import { StateScreen } from '@/components/state-screen';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function BranchDashboardError({ error, reset }: ErrorProps) {
  const t = useTranslations('admin.errors.branch_dashboard');

  useEffect(() => {
    // Report to Sentry with branch dashboard context
    Sentry.captureException(error, {
      tags: {
        feature: 'branch_dashboard',
        errorBoundary: 'true',
      },
      extra: {
        digest: error.digest,
      },
    });
  }, [error]);

  return (
    <StateScreen kind="error" title={t('title')} description={t('description')}>
      <Button onClick={reset}>{t('try_again')}</Button>
    </StateScreen>
  );
}
