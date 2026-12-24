import { expect, type Locator } from '@playwright/test';

export type PublicFacts = Readonly<{
  counterparty: string;
  date: string;
  issue: string;
  outcome: string;
  summary: string;
}>;

const question = (organizer: Locator, name: string) =>
  organizer.locator(`[data-question="${name}"]`);

/** Answers the five questions in their order, each in its own view, up to the review button. */
export async function answerPublicFacts(organizer: Locator, facts: PublicFacts) {
  const next = organizer.getByTestId('free-start-next-question');
  await question(organizer, 'summary').getByRole('textbox').fill(facts.summary);
  await next.click();
  await question(organizer, 'issueType').locator(`[data-answer="${facts.issue}"]`).click();
  await question(organizer, 'incidentDate').locator('input').fill(facts.date);
  await next.click();
  await question(organizer, 'counterparty').getByRole('textbox').fill(facts.counterparty);
  await next.click();
  await question(organizer, 'desiredOutcome').locator(`[data-answer="${facts.outcome}"]`).click();
}

export async function reviewPublicFacts(organizer: Locator, facts: PublicFacts) {
  await answerPublicFacts(organizer, facts);
  await organizer.getByTestId('free-start-review').click();
}

/** The chosen answer to a question, also while another question is in view. */
export async function expectPublicAnswer(
  organizer: Locator,
  name: 'desiredOutcome' | 'issueType',
  answer: string
) {
  const chosen = question(organizer, name).locator('[aria-pressed="true"]');
  await expect(chosen).toHaveCount(1);
  await expect(chosen).toHaveAttribute('data-answer', answer);
}
