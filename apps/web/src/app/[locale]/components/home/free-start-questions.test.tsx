import { createSupportContactsMock } from '@/test/free-start-organizer-harness';
import { answerFact, factValue } from '@/test/free-start-facts';
import { createDraftWriterMock, createIdentityMock } from '@/test/public-intake-fixture';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { freeStartLocaleMessages } from '@/messages/free-start-test-messages';
import { createUseTranslationsMock } from '@/test/next-intl-mock';

const boundaries = vi.hoisted(() => ({ writer: vi.fn(), identity: vi.fn() }));
vi.mock('next-intl', () => ({
  useTranslations: createUseTranslationsMock(() => ({
    ...freeStartLocaleMessages.en,
    common: { errors: { retry: 'Please try again.' } },
  })),
}));
vi.mock('@/i18n/routing', () => ({ Link: () => null }));
vi.mock('@/lib/support-contacts', () => createSupportContactsMock());
vi.mock('@/actions/free-start.core', () => ({ submitFreeStartIntake: boundaries.writer }));
vi.mock('@/actions/claim-pack.core', () => ({ generateClaimPackAction: boundaries.writer }));
vi.mock('@/actions/free-start-drafts', () => createDraftWriterMock(boundaries.writer));
vi.mock('@/lib/auth-client', () => createIdentityMock(boundaries.identity));

import { FreeStartIntakeShell } from './free-start-intake-shell/index';

const copy = freeStartLocaleMessages.en.freeStart;
const next = () => fireEvent.click(screen.getByTestId('free-start-next-question'));
const progress = () => screen.getByTestId('free-start-progress').textContent;

function shownQuestions() {
  return [...document.querySelectorAll<HTMLElement>('[data-question]')]
    .filter(question => !question.hidden)
    .map(question => question.dataset.question);
}

function renderQuestions() {
  render(
    <FreeStartIntakeShell
      continueHref="/login"
      initialCategory="vehicle"
      locale="en"
      tenantId="tenant_ks"
    />
  );
}

describe('one question per view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('walks through the five questions with progress and focus on each one', () => {
    renderQuestions();
    expect(shownQuestions()).toEqual(['summary']);
    expect(progress()).toBe('1 of 5');

    answerFact(copy.details.summary, 'A van hit my parked car.');
    next();
    expect(shownQuestions()).toEqual(['issueType']);
    expect(screen.getByRole('heading', { name: copy.details.issueType })).toHaveFocus();
    // Nothing is chosen yet, so an answer is the only way on.
    expect(screen.queryByTestId('free-start-next-question')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: copy.issues.vehicle.parking_damage }));
    expect(shownQuestions()).toEqual(['incidentDate']);
    expect(progress()).toBe('3 of 5');
    next();
    next();
    expect(shownQuestions()).toEqual(['desiredOutcome']);
    expect(screen.getByRole('button', { name: copy.details.continue })).toBeInTheDocument();
    expect(boundaries.writer).not.toHaveBeenCalled();
  });

  it('keeps every answer on the way back and lists it beside the question', () => {
    renderQuestions();
    answerFact(copy.details.summary, 'A van hit my parked car.');
    next();
    fireEvent.click(screen.getByRole('button', { name: copy.issues.vehicle.collision }));
    fireEvent.click(screen.getByRole('button', { name: copy.details.previous }));
    expect(shownQuestions()).toEqual(['issueType']);
    expect(factValue(copy.details.issueType)).toBe('collision');
    expect(screen.getByTestId('free-start-next-question')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: copy.details.previous }));
    expect(factValue(copy.details.summary)).toBe('A van hit my parked car.');

    const soFar = within(screen.getByTestId('free-start-so-far'));
    expect(soFar.getByText('A van hit my parked car.')).toBeInTheDocument();
    expect(soFar.getByText(copy.issues.vehicle.collision)).toBeInTheDocument();
  });

  it('brings the summary back into view from the safety advice', () => {
    renderQuestions();
    answerFact(copy.details.summary, 'A van hit my parked car.');
    next();
    expect(shownQuestions()).toEqual(['issueType']);
    const advice = within(screen.getByTestId('free-start-urgent-advice'));
    const link = advice.getByRole('link', { name: copy.details.summary });
    fireEvent.click(link, { ctrlKey: true });
    expect(shownQuestions()).toEqual(['issueType']);
    fireEvent.click(link);
    expect(shownQuestions()).toEqual(['summary']);
    expect(document.getElementById('free-start-narrative-heading')).toHaveFocus();
  });

  it('returns to the first question without an answer and says why', () => {
    renderQuestions();
    answerFact(copy.details.summary, 'A van hit my parked car.');
    next();
    fireEvent.click(screen.getByRole('button', { name: copy.issues.vehicle.collision }));
    next();
    next();
    fireEvent.click(screen.getByRole('button', { name: copy.details.continue }));
    expect(screen.getByRole('alert')).toHaveTextContent(copy.validation.completeIntake);
    expect(shownQuestions()).toEqual(['incidentDate']);
    next();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that nothing is sent, until a summary is requested', async () => {
    boundaries.writer.mockRejectedValue(new Error('offline'));
    renderQuestions();
    const notice = screen.getByTestId('free-start-nothing-sent');
    expect(notice).toHaveTextContent(copy.sent.nothing);
    expect(notice).toHaveTextContent(copy.sent.page);

    answerFact(copy.details.summary, 'A van hit my parked car.');
    answerFact(copy.details.issueType, 'collision');
    answerFact(copy.details.incidentDate, '2026-10-03');
    answerFact(copy.details.counterparty, 'Example insurer');
    answerFact(copy.details.desiredOutcome, 'repair');
    next();
    next();
    fireEvent.click(screen.getByRole('button', { name: copy.details.continue }));
    expect(screen.getByTestId('free-start-nothing-sent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: copy.preview.finish }));
    expect(screen.queryByTestId('free-start-nothing-sent')).toBeNull();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
