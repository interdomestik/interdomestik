'use client';

import { PackageOpen } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import styles from './office-list.module.css';

interface OpsEmptyStateProps {
  icon?: ReactNode;
  title?: string;
  officeState?: 'empty' | 'filteredEmpty';
  officeTitle?: string;
  announce?: boolean;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  testId?: string;
}

export function OpsEmptyState({
  icon = <PackageOpen className="w-10 h-10 text-muted-foreground/40" />,
  title,
  officeState,
  officeTitle,
  announce = true,
  subtitle,
  action,
  className,
  testId,
}: Readonly<OpsEmptyStateProps>) {
  if (officeState) {
    return (
      <OfficeEmptyState
        state={officeState}
        title={officeTitle}
        announce={announce}
        action={action}
        className={className}
        testId={testId}
      />
    );
  }
  return (
    <div
      className={[
        'flex flex-col items-center justify-center py-12 px-4 text-center space-y-4',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={testId}
    >
      <div className="flex items-center justify-center w-16 h-16 rounded-full bg-muted/30">
        {icon}
      </div>
      <div className="space-y-1">
        <h3 className="font-semibold text-lg">{title}</h3>
        {subtitle && (
          <p className="text-sm text-muted-foreground max-w-[280px] mx-auto">{subtitle}</p>
        )}
      </div>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

function OfficeEmptyState({
  state,
  title,
  announce,
  action,
  className,
  testId,
}: Readonly<{
  state: 'empty' | 'filteredEmpty';
  title?: string;
  announce: boolean;
  action?: ReactNode;
  className?: string;
  testId?: string;
}>) {
  const t = useTranslations('common.officeList');
  return (
    <div
      className={`${styles.panel} ${styles.targets} space-y-3 p-4 ${className ?? ''}`}
      data-testid={testId}
    >
      {announce ? (
        <output className="block" aria-live="polite" aria-atomic="true">
          {title ?? t(state)}
        </output>
      ) : (
        <p>{title ?? t(state)}</p>
      )}
      {action}
    </div>
  );
}
