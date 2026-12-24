import { ArrowRight } from 'lucide-react';

import { ANSWER_ARROW_CLASS, ANSWER_CLASS } from '../journey-styles';
import { CATEGORY_CONFIG } from './constants';
import { SECONDARY_ACTION_CLASS } from './organizer-styles';
import type { CategoryId, FreeStartCopy } from './types';

type Props = Readonly<{
  selectedCategory: CategoryId | null;
  t: FreeStartCopy;
  onContinue: () => void;
  onSelect: (category: CategoryId) => void;
}>;

export function CategoryStep({ selectedCategory, t, onContinue, onSelect }: Props) {
  return (
    <>
      <div className="grid gap-2.5">
        {CATEGORY_CONFIG.map(category => {
          const Icon = category.icon;
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={selectedCategory === category.id}
              data-testid={`free-start-category-${category.id}`}
              onClick={() => onSelect(category.id)}
              className={ANSWER_CLASS}
            >
              <Icon aria-hidden="true" className="h-6 w-6 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block">{t(`categories.${category.id}.title`)}</span>
                <span className="type-small block font-normal tracking-normal">
                  {t(`categories.${category.id}.examples`)}
                </span>
              </span>
              <ArrowRight aria-hidden="true" className={ANSWER_ARROW_CLASS} />
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onContinue} className={SECONDARY_ACTION_CLASS}>
        {t('choose.continue')}
      </button>
    </>
  );
}
