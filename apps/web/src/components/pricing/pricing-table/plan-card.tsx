'use client';

import { Link } from '@/i18n/routing';
import {
  Building2,
  ChevronRight,
  FileCheck2,
  Loader2,
  MessageSquareText,
  Users,
} from 'lucide-react';
import type { MouseEventHandler } from 'react';
import type { PublicPlanId } from '@/lib/public-plans';
import type { getPublicPlanDisplay } from './plan-model';

const icons = {
  free: MessageSquareText,
  standard: FileCheck2,
  family: Users,
  business: Building2,
};

export type PlanAction =
  | {
      kind: 'button';
      onClick: MouseEventHandler<HTMLButtonElement>;
      disabled: boolean;
      loading: boolean;
    }
  | { kind: 'link' | 'phone'; href: string; testId: string; label?: string };

const actionClass =
  'absolute inset-0 flex items-center justify-end rounded-xl text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50 disabled:hover:bg-transparent touch-manipulation';

export function PlanCard({
  id,
  display,
  selected,
  action,
  ctaLabel,
}: Readonly<{
  id: PublicPlanId;
  display: ReturnType<typeof getPublicPlanDisplay>;
  selected: boolean;
  action?: PlanAction;
  ctaLabel: string;
}>) {
  const Icon = icons[id];
  const titleId = `pricing-plan-${id}`;
  const actionLabel = action?.kind === 'button' ? ctaLabel : action?.label;
  const showActionLabel = id === 'free' && action?.kind === 'link';
  const labelId = `${titleId}-action`;
  const actionName = actionLabel ? `${labelId} ${titleId}` : titleId;
  const actionContent = (
    <>
      {actionLabel && !showActionLabel && (
        <span id={labelId} className="sr-only">
          {actionLabel}
        </span>
      )}
      {action?.kind === 'button' && action.loading ? (
        <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
      ) : (
        <ChevronRight aria-hidden="true" className="size-4" />
      )}
    </>
  );

  return (
    <li
      data-testid={`plan-card-${id}`}
      data-selected-plan={selected ? '1' : '0'}
      className="relative flex min-h-[72px] min-w-0 items-center gap-2 border-b border-border py-3 pr-5 last:border-b-0 data-[selected-plan=1]:bg-primary/5 data-[selected-plan=1]:outline data-[selected-plan=1]:-outline-offset-1 data-[selected-plan=1]:outline-primary sm:min-h-[78px] sm:gap-3"
    >
      <span
        className={`hidden size-[40px] shrink-0 place-items-center rounded-xl min-[360px]:grid ${id === 'standard' ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary'}`}
      >
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 grow">
        <h2 id={titleId} className="text-base font-semibold leading-tight tracking-tight">
          {display.name}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{display.summary}</p>
        {actionLabel && showActionLabel && (
          <span id={labelId} className="mt-1 block text-sm font-semibold text-primary">
            {actionLabel}
          </span>
        )}
      </div>
      <div className="max-w-[34%] shrink-0 text-end">
        <p className="text-lg font-semibold leading-tight text-primary">{display.price}</p>
        {display.period && <p className="text-xs text-muted-foreground">{display.period}</p>}
      </div>
      {action?.kind === 'button' && (
        <button
          type="button"
          data-testid={`plan-cta-${id}`}
          className={`min-h-[44px] ${actionClass}`}
          aria-labelledby={actionName}
          disabled={action.disabled}
          onClick={action.onClick}
        >
          {actionContent}
        </button>
      )}
      {action?.kind === 'link' && (
        <Link
          href={action.href}
          className={actionClass}
          aria-labelledby={actionName}
          data-testid={action.testId}
        >
          {actionContent}
        </Link>
      )}
      {action?.kind === 'phone' && (
        <a
          href={action.href}
          className={actionClass}
          aria-labelledby={actionName}
          data-testid={action.testId}
        >
          {actionContent}
        </a>
      )}
    </li>
  );
}
