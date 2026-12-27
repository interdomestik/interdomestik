'use client';

import { PUBLIC_FREE_START_ENTRY_HREF } from '@/lib/public-membership-entry';
import { PUBLIC_PLANS, PUBLIC_PLAN_ORDER } from '@/lib/public-plans';
import { useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import { PlanCard, type PlanAction } from './plan-card';
import { getPublicPlanDisplay } from './plan-model';
import { shouldRenderBusinessMembershipLink } from './pricing-decisions';
import type { PricingPlan, TranslateFn } from './types';

type OfficeContact = { href: string; label: string };

export function PricingPlanGrid({
  plans = [],
  selectedPlanId = null,
  loadingPriceId = null,
  isPilotMode = false,
  isSessionPending = false,
  freeStartAvailable,
  officeContact,
  locale,
  t,
  onPlanCtaClick,
}: Readonly<{
  plans?: readonly PricingPlan[];
  selectedPlanId?: string | null;
  loadingPriceId?: string | null;
  isPilotMode?: boolean;
  isSessionPending?: boolean;
  freeStartAvailable: boolean;
  officeContact?: OfficeContact | null;
  locale: string;
  t: TranslateFn;
  onPlanCtaClick?: (plan: PricingPlan, trigger: HTMLButtonElement) => void;
}>) {
  const hero = useTranslations('hero');
  const disabled = isPilotMode || isSessionPending || loadingPriceId !== null;
  const officeAction = officeContact && { kind: 'phone' as const, ...officeContact };
  const freeAction = freeStartAvailable
    ? {
        kind: 'link' as const,
        href: PUBLIC_FREE_START_ENTRY_HREF,
        testId: 'pricing-free-start',
        label: hero('callNow'),
      }
    : officeAction && { ...officeAction, testId: 'plan-office-free' };

  return (
    <ul
      data-testid="pricing-plan-card"
      className="mx-auto max-w-[46rem] rounded-[1.25rem] border border-primary/20 bg-card px-3 text-card-foreground shadow-sm sm:px-4"
    >
      {PUBLIC_PLAN_ORDER.map(id => {
        const plan = plans.find(entry => entry.id === id);
        const businessLink =
          id !== 'free' &&
          PUBLIC_PLANS[id].choice === 'business-request' &&
          shouldRenderBusinessMembershipLink({
            planId: id,
            isPilotMode,
            isSessionPending: isSessionPending || loadingPriceId !== null,
          });

        let action: PlanAction | undefined;
        if (PUBLIC_PLANS[id].choice === 'free-start') {
          action = freeAction ?? undefined;
        } else if (officeAction) {
          action = { ...officeAction, testId: `plan-office-${id}` };
        } else if (plan && onPlanCtaClick) {
          action = businessLink
            ? {
                kind: 'link' as const,
                href: '/business-membership',
                testId: 'plan-cta-business',
                label: t('cta'),
              }
            : {
                kind: 'button' as const,
                disabled,
                loading: loadingPriceId !== null && loadingPriceId === plan.priceId,
                onClick: (event: MouseEvent<HTMLButtonElement>) =>
                  onPlanCtaClick(plan, event.currentTarget),
              };
        }

        return (
          <PlanCard
            key={id}
            id={id}
            display={getPublicPlanDisplay(id, t, locale)}
            selected={selectedPlanId === id}
            action={action}
            ctaLabel={t('cta')}
          />
        );
      })}
    </ul>
  );
}
