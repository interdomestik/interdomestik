import { CATEGORY_CONFIG } from '@/app/[locale]/components/home/free-start-intake-shell/constants';
import { DetailsStep } from '@/app/[locale]/components/home/free-start-intake-shell/details-step';
import { parseSecureSaveReviewCopy } from '@/app/[locale]/components/home/free-start-intake-shell/types';
import type {
  FreeStartCopy,
  IssueId,
} from '@/app/[locale]/components/home/free-start-intake-shell/types';
import type { useOrganizerFlow } from '@/app/[locale]/components/home/free-start-intake-shell/use-organizer-flow';
import { isClaimCategoryOpenForIntake } from '@interdomestik/domain-claims/claims/intake-category';
import type { ClaimStartHandoffContext } from '@interdomestik/domain-claims/claims/types';
import { useEffect, useState } from 'react';

import { DormantPreview, type ClaimDraftCopy, type SavedDraftSubmitCopy } from './dormant-preview';

// prettier-ignore
type Props = Readonly<{ signedIn?: boolean; onContinuationRejected?: (receipt?: { id: string; version: number } | null) => void; prepareForContinuation?: () => Promise<import('@/app/[locale]/components/home/free-start-intake-shell/types').SavedDraft | null>; activeDraftId?: string | null; activeDraftVersion?: number | null; claimStart?: { confirmed: true; handoffContext: ClaimStartHandoffContext; incidentCountryCode: ClaimStartHandoffContext['country'] }; confirmationRequired?: boolean; confirmationRequiredCopy?: string; copy: ClaimDraftCopy; flow: ReturnType<typeof useOrganizerFlow>; hasUnsavedChanges?: boolean; issueIds: ReadonlyArray<IssueId>; labels: { category: string; issue: string; outcome: string }; managerOnly?: boolean; neutralOtpHost?: string | null; submitCopy: SavedDraftSubmitCopy; tFree: FreeStartCopy & { raw: (key: string) => unknown } }>;

const NEUTRAL_HOSTS = new Set(['ida.interdomestik.com', 'ida.localhost', 'ida.127.0.0.1.nip.io']);
const INTAKE_CATEGORIES = CATEGORY_CONFIG.filter(({ id }) => isClaimCategoryOpenForIntake(id));
const ACTION_CLASS =
  'inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-primary px-3 max-w-full whitespace-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring py-3 font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 sm:w-auto sm:px-5';

function isNeutralHost(configured?: string | null) {
  return (
    NEUTRAL_HOSTS.has(globalThis.location.hostname) ||
    Boolean(configured && globalThis.location.host.toLowerCase() === configured)
  );
}

export function ClaimDraftMainPanel(props: Props) {
  const { copy, flow, issueIds, labels, neutralOtpHost, tFree } = props;
  const [showAccountContext, setShowAccountContext] = useState(false);
  const accountContext = parseSecureSaveReviewCopy(
    tFree.raw('secureSaveReviewCopy')
  ).accountContext;
  useEffect(() => setShowAccountContext(!isNeutralHost(neutralOtpHost)), [neutralOtpHost]);
  const accountContextNotice =
    showAccountContext && !props.signedIn ? (
      <output
        data-testid="claim-draft-account-context"
        className="block rounded-xl border border-amber-300 bg-amber-50 p-3 font-semibold text-amber-950"
      >
        {accountContext}
      </output>
    ) : null;

  if (flow.step === 'preview' || flow.step === 'complete') {
    return (
      <div className="space-y-4">
        {accountContextNotice}
        <DormantPreview
          key={props.activeDraftId ?? 'unsaved'}
          activeDraftId={props.activeDraftId}
          activeDraftVersion={props.activeDraftVersion}
          prepareForContinuation={props.prepareForContinuation}
          onContinuationRejected={props.onContinuationRejected}
          claimStart={props.claimStart}
          confirmationRequired={props.confirmationRequired}
          confirmationRequiredCopy={props.confirmationRequiredCopy}
          copy={copy}
          draft={flow.draft}
          hasUnsavedChanges={props.hasUnsavedChanges}
          headingRef={flow.stageHeadingRef}
          labels={labels}
          managerOnly={props.managerOnly}
          submitCopy={props.submitCopy}
          tFree={tFree}
        />
        <button
          type="button"
          onClick={() => flow.navigate('details')}
          className="min-h-11 w-full rounded-xl border bg-background px-3 py-2 font-bold text-foreground sm:w-auto"
        >
          {copy.backToDetails}
        </button>
      </div>
    );
  }

  const categoryStep = flow.step === 'category';
  return (
    <div
      data-testid="claim-draft-main-panel"
      className="min-w-0 space-y-4 rounded-2xl border bg-card p-3 text-card-foreground sm:space-y-6 sm:p-7"
    >
      {accountContextNotice}
      <div className="space-y-2">
        <h3
          ref={flow.stageHeadingRef}
          tabIndex={-1}
          className="text-lg font-bold leading-[1.35] sm:text-2xl"
        >
          {categoryStep ? copy.categoryHeading : tFree('details.heading')}
        </h3>
        <p className="text-muted-foreground dark:text-muted-100">
          {categoryStep ? copy.categoryBody : tFree('details.body')}
        </p>
      </div>
      {categoryStep ? (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
            {INTAKE_CATEGORIES.map(category => {
              const selected = flow.selectedCategory === category.id;
              const Icon = category.icon;
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`claim-draft-category-${category.id}`}
                  onClick={() => flow.selectCategory(category.id)}
                  className={`grid min-h-14 min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 rounded-xl border p-3 text-left text-slate-950 sm:p-4 ${selected ? 'border-[#008f91] bg-[#e2f2ef]' : 'border-[#001a33]/20 bg-white'}`}
                >
                  <Icon aria-hidden="true" className="size-5 text-[#006b7b]" />
                  <span className="font-bold leading-[1.35]">
                    {tFree(`categories.${category.id}.title`)}
                  </span>
                  <span className="col-span-2 text-sm text-slate-600">
                    {tFree(`categories.${category.id}.examples`)}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              data-testid="claim-draft-category-continue"
              className={ACTION_CLASS}
              onClick={() => flow.moveToDetails(tFree('validation.chooseCategory'))}
            >
              {copy.categoryContinue}
            </button>
          </div>
        </>
      ) : null}
      {flow.step === 'details' && flow.selectedCategory ? (
        <div
          data-testid="claim-draft-details"
          className="min-w-0 space-y-4 dark:[&_label]:text-card-foreground [&_[data-details-continue]]:min-h-14 [&_[data-details-continue]]:px-2 max-sm:[&_[data-details-continue]]:w-full [&_textarea]:min-w-0 [&_input]:px-1.5 [&_select]:px-1.5 motion-reduce:[&_:is(input,select,textarea,[data-details-continue])]:transition-none"
        >
          <DetailsStep
            draft={flow.draft}
            issueIds={issueIds}
            selectedCategory={flow.selectedCategory}
            setDraftField={flow.setDraftField}
            t={tFree}
            onBack={() => flow.navigate('category')}
            onContinue={() => flow.moveToPreview(tFree('validation.completeIntake'))}
          />
        </div>
      ) : null}
    </div>
  );
}
