import { cn } from '@interdomestik/ui/lib/utils';
import { AlertOctagon, CheckCircle2, Circle, Clock, Info, type LucideIcon } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_CLASS: Readonly<Record<StatusTone, string>> = {
  success: 'bg-success-soft text-success-soft-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  danger: 'bg-destructive-soft text-destructive-soft-foreground',
  info: 'bg-info-soft text-info-soft-foreground',
  neutral: 'bg-muted text-muted-foreground dark:bg-sidebar-accent dark:text-muted-200',
};

const TONE_ICON: Readonly<Record<StatusTone, LucideIcon>> = {
  success: CheckCircle2,
  warning: Clock,
  danger: AlertOctagon,
  info: Info,
  neutral: Circle,
};

/** Claim status → tone: one mapping for every role. Unknown values are neutral. */
const CLAIM_STATUS_TONE: Readonly<Record<string, StatusTone>> = {
  draft: 'neutral',
  submitted: 'info',
  processing: 'info',
  verification: 'info',
  submitted_to_airline: 'warning',
  evaluation: 'warning',
  negotiation: 'warning',
  court: 'danger',
  rejected: 'danger',
  resolved: 'success',
};

export function claimStatusTone(status: string | null | undefined): StatusTone {
  return status && Object.hasOwn(CLAIM_STATUS_TONE, status) ? CLAIM_STATUS_TONE[status] : 'neutral';
}

type StatusPillProps = Readonly<
  Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & {
    tone: StatusTone;
    children: ReactNode;
    /** Hide the tone icon (e.g. when the caller already shows its own). */
    hideIcon?: boolean;
  }
>;

export function StatusPill({
  tone,
  children,
  hideIcon = false,
  className,
  ...rest
}: StatusPillProps) {
  const Icon = TONE_ICON[tone];
  return (
    <span
      {...rest}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 [overflow-wrap:anywhere] forced-colors:border forced-colors:border-[CanvasText]',
        TONE_CLASS[tone],
        className
      )}
    >
      {hideIcon ? null : <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
      <span className="min-w-0">{children}</span>
    </span>
  );
}
