import type { CategoryId, DraftField, DraftState } from './types';

/** The order of the questions. The problem in the person's own words comes first. */
export const FACT_QUESTIONS = [
  'summary',
  'issueType',
  'incidentDate',
  'counterparty',
  'desiredOutcome',
] as const satisfies readonly DraftField[];
export type FactName = (typeof FACT_QUESTIONS)[number];

/** The first question without an answer, or -1. */
export function findUnansweredQuestion(draft: DraftState): number {
  return FACT_QUESTIONS.findIndex(field => draft[field].trim().length === 0);
}

export function hasIncompleteDraft(
  selectedCategory: CategoryId | null,
  draft: DraftState
): boolean {
  return selectedCategory === null || findUnansweredQuestion(draft) !== -1;
}
