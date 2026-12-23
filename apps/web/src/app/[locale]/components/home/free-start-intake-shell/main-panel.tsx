import type { RefObject } from 'react';

import { QUESTION_HEADING_CLASS } from '../journey-styles';
import { CategoryStep } from './category-step';
import { FactsStep } from './facts-step';
import { PreviewStep } from './preview-step';
import type {
  CategoryId,
  DraftState,
  FreeStartCopy,
  IssueId,
  SetDraftField,
  StepId,
} from './types';

type Props = Readonly<{
  categoryLabel: string;
  draft: DraftState;
  headingRef: RefObject<HTMLHeadingElement | null>;
  narrativeHeadingRef?: RefObject<HTMLHeadingElement | null>;
  issueIds: ReadonlyArray<IssueId>;
  issueLabel: string;
  isFinishing: boolean;
  outcomeLabel: string;
  question: number;
  secondaryFinish?: boolean;
  selectedCategory: CategoryId | null;
  setDraftField: SetDraftField;
  step: StepId;
  /** The resolved temporary-result and service-limit truth for the optional summary action. */
  truthBody: string;
  t: FreeStartCopy;
  onBackToCategory: () => void;
  onBackToDetails: () => void;
  onCategorySelect: (category: CategoryId) => void;
  onFinish: () => void;
  onMoveToDetails: () => void;
  onMoveToPreview: () => void;
  onQuestion: (question: number) => void;
}>;

export function FreeStartMainPanel(props: Props) {
  const contentStep = props.step === 'complete' ? 'preview' : props.step;
  const titleKey = contentStep === 'category' ? 'choose.heading' : `${contentStep}.heading`;
  const bodyKey = contentStep === 'category' ? 'choose.body' : `${contentStep}.body`;

  const asking = props.step === 'details' && props.selectedCategory !== null;

  return (
    <div className="space-y-5">
      {asking ? (
        <div className="type-small flex flex-wrap items-center gap-x-3">
          <p>
            {props.t('selectedSituation.label')}{' '}
            <strong className="font-[640] text-foreground">{props.categoryLabel}</strong>
          </p>
          <button
            type="button"
            onClick={props.onBackToCategory}
            className="!min-h-11 rounded-lg px-1 !text-base text-primary underline decoration-1 underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring forced-colors:focus-visible:outline"
          >
            {props.t('selectedSituation.change')}
          </button>
        </div>
      ) : null}
      {/* While a question is in view it is the headline; the name of the step steps back. */}
      <div className="space-y-2">
        <h3
          ref={props.headingRef}
          tabIndex={-1}
          className={`scroll-mt-36 ${asking ? '!text-base outline-none' : QUESTION_HEADING_CLASS}`}
        >
          {props.t(titleKey)}
        </h3>
        {asking ? null : <p className="text-muted-foreground">{props.t(bodyKey)}</p>}
      </div>
      {props.step === 'category' ? (
        <CategoryStep
          selectedCategory={props.selectedCategory}
          t={props.t}
          onContinue={props.onMoveToDetails}
          onSelect={props.onCategorySelect}
        />
      ) : null}
      {props.step === 'details' && props.selectedCategory ? (
        <FactsStep
          draft={props.draft}
          narrativeHeadingRef={props.narrativeHeadingRef}
          question={props.question}
          issueIds={props.issueIds}
          selectedCategory={props.selectedCategory}
          setDraftField={props.setDraftField}
          t={props.t}
          onBack={props.onBackToCategory}
          onContinue={props.onMoveToPreview}
          onQuestion={props.onQuestion}
        />
      ) : null}
      {props.step === 'preview' || props.step === 'complete' ? (
        <PreviewStep
          categoryLabel={props.categoryLabel}
          draft={props.draft}
          issueLabel={props.issueLabel}
          isFinishing={props.isFinishing}
          outcomeLabel={props.outcomeLabel}
          secondaryFinish={props.secondaryFinish}
          step={props.step}
          t={props.t}
          truthBody={props.truthBody}
          onBack={props.onBackToDetails}
          onFinish={props.onFinish}
        />
      ) : null}
    </div>
  );
}
