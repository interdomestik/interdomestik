import type { ClaimPack } from '@interdomestik/domain-claims/claim-pack';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { EMPTY_DRAFT } from './constants';
import { findUnansweredQuestion, hasIncompleteDraft } from './intake-validation';
import type { AnonymousDraftSnapshot } from './anonymous-draft-recovery';
import type { CategoryId, DraftState, SavedDraft, SetDraftField, StepId } from './types';

export function useOrganizerFlow(
  initialCategory?: CategoryId,
  detailsArrivalOwned?: RefObject<boolean>
) {
  const [step, setStep] = useState<StepId>(initialCategory ? 'details' : 'category');
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | null>(
    initialCategory ?? null
  );
  const [question, setQuestion] = useState(0);
  /** The facts were sent for a summary, or an earlier visit wrote them and may have sent them. */
  const [maybeSent, setMaybeSent] = useState(false);
  const [draft, setDraft] = useState<DraftState>(EMPTY_DRAFT);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isFinishingIntake, setIsFinishingIntake] = useState(false);
  const [claimPack, setClaimPack] = useState<ClaimPack | null>(null);
  const validationErrorRef = useRef<HTMLParagraphElement | null>(null);
  const stageHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const previousStepRef = useRef(step);
  const intakeOperationRef = useRef(0);

  useEffect(
    () => () => {
      // Unmount releases UI ownership without cancelling or resending the accepted request.
      intakeOperationRef.current += 1;
    },
    []
  );

  useEffect(() => {
    if (validationError) validationErrorRef.current?.focus();
  }, [validationError]);

  useEffect(() => {
    if (previousStepRef.current !== step && !(step === 'details' && detailsArrivalOwned?.current)) {
      stageHeadingRef.current?.focus();
    }
    previousStepRef.current = step;
  }, [detailsArrivalOwned, step]);

  /**
   * One intake operation owns the completion it started.
   *
   * Releasing hands ownership to the next explicit request: the obsolete result is cleared so it
   * can never reappear for changed facts, and this organizer stops waiting for the operation it
   * was running. The request already sent is never unsent, cancelled or resent.
   */
  const releaseIntakeOperation = () => {
    intakeOperationRef.current += 1;
    setIsFinishingIntake(current => (current ? false : current));
    setClaimPack(current => (current ? null : current));
  };

  const beginIntakeOperation = () => {
    intakeOperationRef.current += 1;
    setMaybeSent(true);
    return intakeOperationRef.current;
  };

  const ownsIntakeOperation = (operation: number) => operation === intakeOperationRef.current;

  const selectCategory = (category: CategoryId) => {
    // A different situation is a different intake: whatever the previous one returns is obsolete.
    releaseIntakeOperation();
    setSelectedCategory(category);
    setQuestion(0);
    setDraft(current => ({ ...current, issueType: '' }));
    setValidationError(null);
  };

  const moveToDetails = (message: string) => {
    if (!selectedCategory) return setValidationError(message);
    setValidationError(null);
    setQuestion(0);
    setStep('details');
  };

  const moveToPreview = (message: string) => {
    if (hasIncompleteDraft(selectedCategory, draft)) {
      // One question is in view, so the message and the missing answer appear together.
      setQuestion(Math.max(findUnansweredQuestion(draft), 0));
      return setValidationError(message);
    }
    setValidationError(null);
    setStep('preview');
  };

  const setDraftField: SetDraftField = (field, value) => {
    // Deliberately editing the facts makes an earlier answer about the previous facts obsolete.
    releaseIntakeOperation();
    setDraft(current => ({ ...current, [field]: value }));
  };

  const navigate = (nextStep: StepId) => {
    // Going back to edit, or re-entering the situation that is already selected, is a deliberate
    // return to the facts; the completion the customer left behind no longer owns this organizer.
    releaseIntakeOperation();
    setValidationError(null);
    setQuestion(0);
    setStep(nextStep);
  };

  const resumeDraft = (saved: SavedDraft) => {
    releaseIntakeOperation();
    setSelectedCategory(saved.category);
    setMaybeSent(true);
    setQuestion(0);
    setDraft({
      counterparty: saved.counterparty,
      desiredOutcome: saved.desiredOutcome,
      incidentDate: saved.incidentDate,
      issueType: saved.issueType,
      summary: saved.summary,
    });
    setStep(saved.resumeStep);
    setValidationError(null);
  };

  const restoreAnonymousDraft = (saved: AnonymousDraftSnapshot) => {
    releaseIntakeOperation();
    setSelectedCategory(saved.category);
    // An empty draft only clears the facts of the previous situation; it comes from no visit.
    if (saved.draft !== EMPTY_DRAFT) setMaybeSent(true);
    setQuestion(0);
    setDraft(saved.draft);
    setStep(saved.resumeStep);
    setValidationError(null);
  };

  const resetDraft = () => {
    releaseIntakeOperation();
    setSelectedCategory(initialCategory ?? null);
    setDraft(EMPTY_DRAFT);
    setQuestion(0);
    setMaybeSent(false);
    setStep(initialCategory ? 'details' : 'category');
    setValidationError(null);
  };

  return {
    beginIntakeOperation,
    claimPack,
    draft,
    isFinishingIntake,
    maybeSent,
    navigate,
    moveToDetails,
    moveToPreview,
    ownsIntakeOperation,
    question,
    resetDraft,
    restoreAnonymousDraft,
    resumeDraft,
    selectedCategory,
    selectCategory,
    setClaimPack,
    setDraftField,
    setIsFinishingIntake,
    setQuestion,
    setStep,
    setValidationError,
    stageHeadingRef,
    step,
    validationError,
    validationErrorRef,
  };
}
