'use client';

import { StatusPill } from '@/components/ui/status-pill';
import { cn } from '@interdomestik/ui/lib/utils';
import { Shield } from 'lucide-react';
import { useLocale } from 'next-intl';
import { formatPilotDate } from '@/lib/utils/date';
import { ReactNode, useSyncExternalStore } from 'react';

const subscribeToNothing = (): (() => void) => () => undefined;

interface AdminPageHeaderProps {
  title: string;
  subtitle?: string | ReactNode;
  tenantName?: string;
  actions?: ReactNode;
  className?: string;
  headingId?: string;
}

export function AdminPageHeader({
  title,
  subtitle,
  tenantName,
  actions,
  className,
  headingId,
}: AdminPageHeaderProps) {
  const locale = useLocale();
  // Read the clock only on the client: server and client renders may straddle midnight.
  const formattedDate = useSyncExternalStore(
    subscribeToNothing,
    () => formatPilotDate(new Date(), locale, ''),
    () => ''
  );

  return (
    <div
      className={cn(
        'flex flex-col gap-5 md:flex-row md:items-center md:justify-between',
        className
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id={headingId} className="text-foreground">
            {title}
          </h1>
          {tenantName && (
            <StatusPill tone="info" hideIcon className="font-medium">
              <span className="inline-flex items-center gap-1">
                <Shield aria-hidden="true" className="size-3 shrink-0" />
                {tenantName}
              </span>
            </StatusPill>
          )}
        </div>
        <p className="text-sm text-muted-foreground dark:text-muted-300">
          {formattedDate ? `${formattedDate} • ` : ''}
          {subtitle}
        </p>
      </div>

      {actions && <div className="flex max-w-full flex-wrap gap-2 md:shrink-0">{actions}</div>}
    </div>
  );
}
