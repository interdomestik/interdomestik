import { ShieldAlert } from 'lucide-react';
import { flushSync } from 'react-dom';

import { focusFragmentTarget, isOrdinaryActivation } from './arrival-navigation';
import type { CategoryId, FreeStartCopy } from './types';

type AdvisedCategory = 'property' | 'vehicle';

const ADVICE_ITEM_KEYS: Readonly<Record<AdvisedCategory, ReadonlyArray<string>>> = {
  property: ['danger', 'utilities', 'contact'],
  vehicle: ['injury', 'movement', 'contact'],
};

type Props = Readonly<{
  selectedCategory: CategoryId | null;
  t: FreeStartCopy;
  /** Brings the summary question into view; only one question is shown at a time. */
  onSummary: () => void;
}>;

function advisedCategory(category: CategoryId | null): AdvisedCategory | null {
  return category === 'property' || category === 'vehicle' ? category : null;
}

/**
 * Concise qualified urgent advice for the supported reporting categories. It replaces the former
 * question stages: the advice stays visible beside the facts instead of gating them, and it never
 * promises a response, a medical judgement or coverage.
 */
export function UrgentAdvice({ onSummary, selectedCategory, t }: Props) {
  const category = advisedCategory(selectedCategory);
  if (!category) return null;

  return (
    <section
      aria-labelledby="free-start-urgent-advice-heading"
      data-category={category}
      data-testid="free-start-urgent-advice"
      className="flex items-start gap-3 max-w-[40rem] rounded-panel bg-[hsl(var(--warning-surface))] p-4 forced-colors:border"
    >
      <ShieldAlert
        aria-hidden="true"
        className="mt-0.5 h-5 w-5 shrink-0 text-warning-soft-foreground"
      />
      <div className="space-y-2">
        <h3
          id="free-start-urgent-advice-heading"
          tabIndex={-1}
          className="scroll-mt-24 outline-none"
        >
          {t('urgentAdvice.heading')}
        </h3>
        <ul className="space-y-1 leading-6">
          {ADVICE_ITEM_KEYS[category].map(item => (
            <li key={item}>{t(`urgentAdvice.${category}.${item}`)}</li>
          ))}
        </ul>
        <a
          href="#free-start-narrative-heading"
          onClick={event => {
            // The question must be in view before it can take the focus. A new tab changes nothing here.
            if (isOrdinaryActivation(event)) flushSync(onSummary);
            focusFragmentTarget(event);
          }}
          className="inline-flex min-h-11 items-center rounded-lg text-base font-semibold text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          {t('details.summary')}
        </a>
      </div>
    </section>
  );
}
