// prettier-ignore
import type { DraftState, FreeStartCopy } from '@/app/[locale]/components/home/free-start-intake-shell/types';
import type { ClaimStartHandoffContext } from '@interdomestik/domain-claims/claims/types';
import Link from 'next/link';
import { savedDraftRecoveryHref } from '@/lib/saved-draft-deployment-recovery';
import { useLocale } from 'next-intl';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { isSavedDraftId, useSavedDraftClaim } from './use-saved-draft-claim';
// prettier-ignore
export type ClaimDraftCopy = Readonly<{ backToDetails: string; categoryBody: string; categoryContinue: string; categoryHeading: string; existingCaseSuccess: string; heading: string; previewBody: string; previewHeading: string; submitDisabled: string; submitExplanation: string; submitFirstSaveExplanation: string; submitIncompleteExplanation: string; submitMembershipExplanation: string; submitUnsavedExplanation: string; supporting: string; truth: string; unsupported: string }>;
export function parseClaimDraftCopy(value: unknown): ClaimDraftCopy {
  return JSON.parse(String(value)) as ClaimDraftCopy;
}
// prettier-ignore
export type SavedDraftSubmitCopy = Readonly<{ failed: string; goToClaim: string; goToClaims: string; label: string; referenceLabel: string; reload?: string; outdated?: string; success: string; unexpected: string }>;
// prettier-ignore
type Props = Readonly<{ onContinuationRejected?: (receipt?: { id: string; version: number } | null) => void; prepareForContinuation?: () => Promise<import('@/app/[locale]/components/home/free-start-intake-shell/types').SavedDraft | null>; activeDraftId?: string | null; activeDraftVersion?: number | null; claimStart?: { confirmed: true; handoffContext: ClaimStartHandoffContext; incidentCountryCode: ClaimStartHandoffContext['country'] }; confirmationRequired?: boolean; confirmationRequiredCopy?: string; copy: ClaimDraftCopy; draft: DraftState; hasUnsavedChanges?: boolean; headingRef: RefObject<HTMLHeadingElement | null>; labels: { category: string; issue: string; outcome: string }; managerOnly?: boolean; submitCopy: SavedDraftSubmitCopy; tFree: FreeStartCopy }>;
// prettier-ignore
function selectSubmitExplanation(copy: ClaimDraftCopy, membership: boolean, confirmationRequired: boolean, confirmationRequiredCopy: string | undefined, incomplete: boolean, unsaved: boolean, firstSaveExplanation: string | false): string {
  if (membership) return copy.submitMembershipExplanation;
  if (incomplete) return copy.submitIncompleteExplanation;
  if (unsaved) return copy.submitUnsavedExplanation;
  if (firstSaveExplanation) return firstSaveExplanation;
  return (confirmationRequired && confirmationRequiredCopy) || copy.submitExplanation;
}
function draftReadiness(props: Props) {
  const {
    activeDraftId,
    activeDraftVersion,
    draft,
    managerOnly,
    hasUnsavedChanges,
    confirmationRequired,
  } = props;
  const values = [
    draft.issueType,
    draft.incidentDate,
    draft.counterparty,
    draft.desiredOutcome,
    draft.summary,
  ];
  const persisted = Boolean(isSavedDraftId(activeDraftId) && activeDraftVersion);
  const incomplete = persisted && values.some(value => !value.trim());
  const firstSaveExplanation =
    !managerOnly &&
    activeDraftId == null &&
    activeDraftVersion == null &&
    values.every(value => value.trim()) &&
    props.copy.submitFirstSaveExplanation;
  const readyExceptUnsavedChanges = Boolean(!managerOnly && persisted && !incomplete);
  return {
    eligible: readyExceptUnsavedChanges && !hasUnsavedChanges && !confirmationRequired,
    unsaved: Boolean(readyExceptUnsavedChanges && hasUnsavedChanges),
    incomplete,
    firstSaveExplanation,
  };
}
const PREVIEW_ACTION =
  'max-w-full whitespace-normal rounded-xl bg-primary px-3 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function reloadAction(locale: string, props: Props): ReactNode {
  if (!props.activeDraftId) return null;
  const href = savedDraftRecoveryHref(
    locale,
    props.activeDraftId,
    props.claimStart?.handoffContext
  );
  if (!href) return null;
  return (
    <a
      href={href}
      data-testid="claim-draft-reload"
      className={`inline-flex min-h-14 w-full items-center justify-center ${PREVIEW_ACTION} font-bold text-primary-foreground sm:w-auto`}
    >
      {props.submitCopy.reload}
    </a>
  );
}
export function DormantPreview(props: Props) {
  // prettier-ignore
  const { activeDraftId, activeDraftVersion, claimStart, confirmationRequired, confirmationRequiredCopy, copy, draft, headingRef, labels, managerOnly, submitCopy, tFree } = props, failureRef = useRef<HTMLParagraphElement>(null), successRef = useRef<HTMLOutputElement>(null), locale = useLocale();
  // prettier-ignore
  const facts = [[tFree('preview.categoryLabel'), labels.category], [tFree('preview.issueLabel'), labels.issue], [tFree('preview.dateLabel'), draft.incidentDate], [tFree('preview.counterpartyLabel'), draft.counterparty], [tFree('preview.outcomeLabel'), labels.outcome], [tFree('preview.summaryLabel'), draft.summary]];
  const { eligible, unsaved, incomplete, firstSaveExplanation } = draftReadiness(props);
  // prettier-ignore
  const submitExplanation = selectSubmitExplanation(copy, Boolean(managerOnly), Boolean(confirmationRequired), confirmationRequiredCopy, incomplete, unsaved, firstSaveExplanation);
  const { claim, failure, needsReload, lookupStatus, origin, pending, submit } = useSavedDraftClaim(
    {
      claimStart,
      prepareForContinuation: props.prepareForContinuation,
      onContinuationRejected: props.onContinuationRejected,
      draftId: activeDraftId,
      draftVersion: activeDraftVersion,
      eligible,
      failedCopy: submitCopy.failed,
      unexpectedCopy: submitCopy.unexpected,
      outdatedCopy: submitCopy.outdated,
    }
  );
  const showTruth = Boolean(!claim && !eligible);
  // prettier-ignore
  useEffect(() => { if (failure) failureRef.current?.focus(); else if (claim && origin === 'user_submit') successRef.current?.focus(); }, [failure, claim, origin]);
  let submitAction: ReactNode;
  if (claim) {
    submitAction = (
      <output
        ref={successRef}
        data-testid="claim-created-success"
        data-claim-number={claim.number}
        tabIndex={-1}
        className="block space-y-3 rounded-xl border border-[hsl(var(--success))] bg-[hsl(var(--success-soft))] p-3 text-left text-[hsl(var(--success-soft-foreground))]"
      >
        <span className="block text-sm font-semibold">{submitCopy.referenceLabel}</span>
        <span className="block select-text text-xl font-bold leading-[1.35] tabular-nums [overflow-wrap:anywhere]">
          {claim.number}
        </span>
        <span className="block leading-relaxed">
          {origin === 'background_lookup' ? copy.existingCaseSuccess : submitCopy.success}
        </span>
        <Link
          className={`flex min-h-14 w-full items-center justify-center ${PREVIEW_ACTION} text-center font-bold text-primary-foreground hover:bg-primary/90`}
          href={`/${locale}/member/claims/${claim.id}`}
        >
          {submitCopy.goToClaim}
        </Link>
      </output>
    );
  } else if (eligible && needsReload) {
    submitAction = reloadAction(locale, props);
  } else if (eligible) {
    submitAction = (
      <button
        type="button"
        data-testid="claim-draft-submit"
        disabled={pending || lookupStatus === 'checking'}
        aria-busy={pending || lookupStatus === 'checking'}
        onClick={submit}
        className={`min-h-14 w-full ${PREVIEW_ACTION} font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-60`}
      >
        {submitCopy.label}
      </button>
    );
  } else {
    submitAction = (
      <button
        type="button"
        disabled
        data-testid="claim-draft-submit-disabled"
        aria-describedby="claim-draft-submit-explanation"
        className="min-h-14 w-full cursor-not-allowed rounded-xl bg-slate-200 px-3 py-3 font-bold text-slate-700"
      >
        {copy.submitDisabled}
      </button>
    );
  }
  return (
    <div
      data-testid="claim-draft-dormant-preview"
      className="min-w-0 space-y-4 rounded-2xl border bg-card p-3 text-card-foreground [overflow-wrap:anywhere] sm:space-y-6 sm:p-7"
    >
      <div className="space-y-2">
        <h3 ref={headingRef} tabIndex={-1} className="text-lg font-bold leading-[1.35] sm:text-2xl">
          {copy.previewHeading}
        </h3>
        <p className="text-muted-foreground dark:text-muted-100">{copy.previewBody}</p>
      </div>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0 border-b py-2 sm:rounded-xl sm:border sm:p-3">
            <dt className="text-sm font-semibold text-muted-foreground dark:text-muted-100">
              {label}
            </dt>
            <dd className="mt-1 whitespace-pre-wrap font-medium [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {showTruth ? (
        <div className="rounded-2xl border border-primary/30 bg-primary-soft p-4 font-semibold leading-6 text-foreground">
          {copy.truth}
        </div>
      ) : null}
      <div className="flex justify-end">
        <div className="w-full min-w-0 sm:max-w-md">
          {submitAction}
          {showTruth ? (
            <p
              id="claim-draft-submit-explanation"
              className="mt-2 text-sm text-muted-foreground dark:text-muted-100"
            >
              {submitExplanation}
            </p>
          ) : null}
          {failure ? (
            <p
              ref={failureRef}
              role="alert"
              tabIndex={-1}
              className="mt-2 rounded-lg bg-rose-50 p-2 text-sm font-semibold text-rose-900 outline-none"
            >
              {failure}{' '}
              <Link
                className="inline-flex min-h-11 items-center underline"
                href={`/${locale}/member/claims`}
              >
                {submitCopy.goToClaims}
              </Link>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
