'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { AccountDraftStatus } from './account-draft-status';
import { AnonymousDraftRecoveryBand } from './anonymous-draft-recovery-band';
import type { BrowserRecoveryDecision } from './browser-recovery-disclosure';
import { EMPTY_DRAFT } from './constants';
import { useFreeStartViewModel, useSecureIntentGuard } from './free-start-view-model';
import { FreeStartMainPanel } from './main-panel';
import { NoScriptSituationGuidance } from '../closed-situation-guidance';
import { NothingSentNotice } from './nothing-sent-notice';
import { OrganizerHeader } from './organizer-header';
// prettier-ignore
import { parseSaveEntryCopy } from './secure-save-entry';
import { PublicSaveOptions } from './public-save-options';
import { FreeStartSidebar } from './sidebar';
import { TrustBoundary } from './trust-boundary';
import { TrustGuidance } from './trust-guidance';
// prettier-ignore
import { draftFingerprint, type CategoryId, type FreeStartCopy, type FreeStartOrganizerProps } from './types';
import { UrgentAdvice } from './urgent-advice';
import { useAnonymousDraftRecovery } from './use-anonymous-draft-recovery';
import { useDraftLifecycle } from './use-draft-lifecycle';
import { useIntakeOpened } from './use-intake-opened';
import { useOrganizerFlow } from './use-organizer-flow';
import { usePublicCategoryIntent } from './use-public-category-intent';
import { usePublicIntakeArrival } from './use-public-intake-arrival';
import { usePublicSaveArea } from './use-public-save-area';
// prettier-ignore
const ClaimPackResult = dynamic(() => import('../claim-pack-result').then(module => module.ClaimPackResult), { ssr: false });
// prettier-ignore
export async function resetAfterRecoveryClear(clear: () => Promise<boolean> | boolean, reset: () => void): Promise<boolean> { if (!(await clear())) { return false; } reset(); return true; }
export function FreeStartIntakeShell(props: FreeStartOrganizerProps) {
  const t = useTranslations('freeStart'),
    tCommon = useTranslations('common');
  const [recoveryDecision, setRecoveryDecision] = useState<BrowserRecoveryDecision>('pending');
  const arrivalOwnership = useRef(false);
  const flow = useOrganizerFlow(props.initialCategory, arrivalOwnership);
  const draftLifecycle = useDraftLifecycle({
    account: props.draftAccount,
    category: flow.selectedCategory,
    draft: flow.draft,
    onReset: flow.resetDraft,
    onResume: flow.resumeDraft,
    step: flow.step,
  });
  const secureIntent = useSecureIntentGuard(draftLifecycle.onVerified);
  // prettier-ignore
  const recovery = useAnonymousDraftRecovery({
    activeFingerprint: draftLifecycle.active ? draftFingerprint(draftLifecycle.active.category, draftLifecycle.active, draftLifecycle.active.resumeStep) : null,
    activeId: draftLifecycle.active?.id ?? null,
    allowWrites: recoveryDecision === 'enabled',
    category: flow.selectedCategory,
    draft: flow.draft,
    lifecycleState: draftLifecycle.state,
    neutralHost: props.neutralOtpHost,
    onExternalChange: secureIntent.invalidate,
    onReset: draftLifecycle.startAnother,
    onRestoreReset: draftLifecycle.startRestoration,
    // Adopts browser facts only once that accepted reset's own lease completes for them.
    onRestore: (snapshot, lease) => { if (!lease || !draftLifecycle.completeRestoration(lease, snapshot)) { return false; } flow.restoreAnonymousDraft(snapshot); return true; },
    resetCategory: props.initialCategory ?? null,
    step: flow.step,
  });
  // prettier-ignore
  const view = useFreeStartViewModel({ flow, props, t, tCommon }), recoveryPending = !recovery.ready || recovery.busy || Boolean(recovery.offer), secureActionsBlocked = recoveryPending || recovery.state === 'retained';
  const arrival = usePublicIntakeArrival({
    blocked: recoveryPending,
    category: flow.selectedCategory,
    ownership: arrivalOwnership,
    recoveryOffer: Boolean(recovery.offer),
    recoveryBusy: recovery.busy,
    step: flow.step,
  });
  const recoveryView = {
    ...recovery,
    discard: () => {
      secureIntent.invalidate();
      if (recovery.offer || recovery.state === 'conflict' || recovery.state === 'retained') {
        setRecoveryDecision('disabled');
      }
      recovery.discard();
    },
    resume: () => {
      secureIntent.invalidate();
      setRecoveryDecision('enabled');
      recovery.resume();
    },
  };
  // One supported-data boundary for every deliberate situation entry: the organizer category
  // buttons and a public hero selection both land here, and both open the facts directly.
  const enterCategory = (category: CategoryId, arrivalAllowed = true) => {
    arrival.request(category, arrivalAllowed);
    if (category === flow.selectedCategory) {
      // Re-choosing the current situation keeps the typed issue; it is not a category change.
      if (flow.step !== 'details') flow.navigate('details');
      else flow.setQuestion(0);
      return;
    }
    // Injury-origin notes are never eligible for recovery, so they cannot follow the customer
    // into a vehicle or property entry on a neutral host.
    if (
      recovery.neutralHost &&
      flow.selectedCategory === 'injury' &&
      (category === 'vehicle' || category === 'property')
    ) {
      flow.restoreAnonymousDraft({ category, draft: EMPTY_DRAFT, resumeStep: 'details' });
      return;
    }
    flow.selectCategory(category);
    flow.setStep('details');
  };
  usePublicCategoryIntent({
    // `recovery.busy` covers only the explicit resume/discard actions, never ordinary autosave,
    // so a selection made while one of them runs is consumed instead of replayed afterwards.
    decided: Boolean(recovery.offer) || recovery.busy,
    intent: props.categoryIntent,
    onEnter: enterCategory,
    onDecided: arrival.requestDecision,
    resolved: recovery.ready,
  });
  // The save area is one optional disclosure: closed while facts are entered, revealed directly on
  // review of an admitted situation, and held open by any real save work.
  const saveEntryCopy = parseSaveEntryCopy(t.raw('saveEntry'));
  const saveOptions = usePublicSaveArea({
    category: flow.selectedCategory,
    step: flow.step,
    lifecycle: draftLifecycle,
    neutralOtpHost: props.neutralOtpHost,
  });
  const { neutralFrontDoor, saveAvailable, reviewingAdmitted } = saveOptions;
  const noRecoveryBody = (
    JSON.parse(String(t.raw('secureSaveReviewCopy'))) as { noRecovery: string }
  ).noRecovery;
  const trustBoundaryT: FreeStartCopy = key => {
    if (key !== 'trustBoundary.body') return t(key);
    if (draftLifecycle.verified) return `${t('accountDraft.body')} ${t('trustBoundary.short')}`;
    return recovery.enabled ? t(key) : noRecoveryBody;
  };
  const secureLifecycle = {
    ...draftLifecycle,
    onVerified: secureIntent.onVerified,
    async startAnother() {
      secureIntent.invalidate();
      return await draftLifecycle.startAnother(recovery.clearBeforeReset);
    },
  };
  const { opened, sectionRef } = useIntakeOpened(
    Boolean(props.startOpen || flow.selectedCategory || recovery.offer || draftLifecycle.verified)
  );
  let saveBehavior = 'explicit-only';
  if (draftLifecycle.verified) saveBehavior = 'account-autosave';
  else if (recovery.enabled) saveBehavior = 'device-recovery';
  return (
    <section
      ref={sectionRef}
      id="free-start-intake"
      data-testid="free-start-intake-shell"
      data-wp18-theme="public"
      className={`${opened ? '' : 'hidden target:block has-[:target]:block '}scroll-mt-24 border-t border-border bg-card [overflow-wrap:anywhere]`}
    >
      <noscript>
        <NoScriptSituationGuidance />
      </noscript>
      <NothingSentNotice
        maybeSent={flow.maybeSent}
        recovery={recovery}
        t={t}
        verified={draftLifecycle.verified}
      />
      <div
        data-testid="premium-free-start-organizer"
        data-save-behavior={saveBehavior}
        className="mx-auto w-full max-w-[74rem] space-y-6 px-[16px] pb-12 pt-6 sm:px-6 sm:pb-16 sm:pt-9"
      >
        <AnonymousDraftRecoveryBand recovery={recoveryView} />
        <OrganizerHeader t={t} />
        <AccountDraftStatus lifecycle={draftLifecycle} locale={props.locale} />
        <p
          data-testid="free-start-result-announcement"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
        >
          {flow.step === 'complete' && flow.claimPack ? t('result.announcement') : ''}
        </p>
        {flow.validationError ? (
          <p
            ref={flow.validationErrorRef}
            data-testid="free-start-validation-error"
            role="alert"
            tabIndex={-1}
            className="rounded-lg border border-[hsl(var(--destructive))] bg-[hsl(var(--destructive-soft))] px-4 py-3 text-base font-semibold text-[hsl(var(--destructive-soft-foreground))] outline-none focus-visible:ring-[3px] focus-visible:ring-[hsl(var(--destructive))]"
          >
            {flow.validationError}
          </p>
        ) : null}
        {flow.step === 'details' ? (
          <UrgentAdvice
            selectedCategory={flow.selectedCategory}
            t={t}
            onSummary={() => flow.setQuestion(0)}
          />
        ) : null}
        {flow.step === 'complete' && flow.claimPack ? (
          <div data-testid="free-start-complete" data-layout="full-width">
            <ClaimPackResult
              ctaHref={props.continueHref}
              ctaLabel={view.continueLabel}
              pack={flow.claimPack}
              truthBody={trustBoundaryT('trustBoundary.body')}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 min-[900px]:grid-cols-[minmax(0,40rem)_22rem] min-[900px]:justify-between">
            <div className="min-w-0 space-y-6">
              {/* prettier-ignore */}
              <div data-testid="free-start-recovery-editor" inert={recoveryPending ? true : undefined}>
              <FreeStartMainPanel
                categoryLabel={view.categoryLabel}
                draft={flow.draft}
                headingRef={flow.stageHeadingRef}
                narrativeHeadingRef={arrival.headingRef}
                issueIds={view.issueIds}
                issueLabel={view.issueLabel}
                isFinishing={flow.isFinishingIntake}
                outcomeLabel={view.outcomeLabel}
                question={flow.question}
                secondaryFinish={neutralFrontDoor && reviewingAdmitted && !secureActionsBlocked}
                selectedCategory={flow.selectedCategory}
                setDraftField={flow.setDraftField}
                step={flow.step}
                t={t}
                truthBody={trustBoundaryT('trustBoundary.body')}
                onBackToCategory={() => flow.navigate('category')}
                onBackToDetails={() => { arrival.request(flow.selectedCategory); flow.navigate('details'); }}
                onCategorySelect={enterCategory}
                onFinish={view.finishIntake}
                onMoveToDetails={() => { arrival.request(flow.selectedCategory); flow.moveToDetails(t('validation.chooseCategory')); }}
                onMoveToPreview={() => flow.moveToPreview(view.validationMessage)}
                onQuestion={question => { flow.setValidationError(null); flow.setQuestion(question); }}
              />
            </div>
              <TrustGuidance selectedCategory={flow.selectedCategory} t={t} />
            </div>
            <FreeStartSidebar
              confidenceLevel={view.confidenceLevel}
              contacts={view.contacts}
              continueHref={props.continueHref}
              continueLabel={view.continueLabel}
              draft={flow.draft}
              issueLabel={view.issueLabel}
              outcomeLabel={view.outcomeLabel}
              step={flow.step}
              t={t}
            />
          </div>
        )}
        <TrustBoundary t={trustBoundaryT} concise={neutralFrontDoor && saveAvailable} />
        <PublicSaveOptions
          area={saveOptions}
          blocked={secureActionsBlocked}
          decision={recoveryDecision}
          epoch={secureIntent.epoch}
          lifecycle={secureLifecycle}
          organizerProps={props}
          recovery={recovery}
          saveEntryCopy={saveEntryCopy}
          setDecision={setRecoveryDecision}
        />
      </div>
    </section>
  );
}
