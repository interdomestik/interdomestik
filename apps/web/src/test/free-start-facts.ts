/**
 * The public intake shows one question per view. These helpers answer a question where it stands
 * and read it back, whichever control it has, and walk to the review as a visitor does.
 */
import { fireEvent, screen } from '@testing-library/react';

function answers(question: HTMLElement): HTMLButtonElement[] {
  return [...question.querySelectorAll<HTMLButtonElement>('button[data-answer]')];
}

export function answerFact(label: string, value: string): void {
  const question = screen.getByLabelText(label);
  if (question.getAttribute('role') !== 'group') {
    fireEvent.change(question, { target: { value } });
    return;
  }
  const answer = answers(question).find(button => button.dataset.answer === value);
  if (!answer) throw new Error(`No answer ${value} to ${label}`);
  fireEvent.click(answer);
}

/** The value of a field, or the chosen answer; empty while nothing is given. */
export function factValue(label: string): string {
  const question = screen.getByLabelText<HTMLInputElement>(label);
  if (question.getAttribute('role') !== 'group') return question.value;
  const chosen = answers(question).filter(button => button.getAttribute('aria-pressed') === 'true');
  if (chosen.length > 1) throw new Error(`More than one answer to ${label}`);
  return chosen[0]?.dataset.answer ?? '';
}

/** Goes on from the question in view to the last one, and asks for the review there. */
export function reviewFacts(): void {
  for (let step = 0; step < 5; step += 1) {
    const review = screen.queryByTestId('free-start-review');
    if (review) {
      fireEvent.click(review);
      return;
    }
    fireEvent.click(screen.getByTestId('free-start-next-question'));
  }
  throw new Error('The review was not reached');
}
