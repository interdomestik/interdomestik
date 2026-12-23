import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mocks, pageTree, renderPage } from './_core.entry.shared.test-support';
import { applyDefaultMocks } from './_core.entry.test-support';
import { deferred, inRow, mine, second, STALE } from './handoff-outcomes.test-support';

const closed = { ...mine, status: 'closed' };
const reassigned = { ...mine, staffId: 'staff-2', staffName: 'Staff Two' };

const row = () => inRow(0);
const keptTexts = () => screen.queryAllByTestId('staff-support-handoff-kept-text');
const responseInput = () => row().getByTestId('staff-support-handoff-public-response-input');

type View = Awaited<ReturnType<typeof renderPage>>;

async function refreshTo(view: View, queue: readonly unknown[]) {
  mocks.getQueue.mockResolvedValue(queue);
  view.rerender(await pageTree({ status: 'all' }));
}

async function submit(testId: string) {
  await act(() => {
    fireEvent.submit(row().getByTestId(testId));
  });
}

async function toggleDetail() {
  await act(() => {
    fireEvent.click(row().getByTestId('staff-support-handoff-detail-toggle'));
  });
}

/** Readable, selectable and copyable: a named, enabled, read-only field with the whole text. */
function expectKept(text: string) {
  const [kept, ...others] = keptTexts();
  expect(others).toEqual([]);
  expect(kept).toBe(screen.getByRole('textbox', { name: 'actions.kept_text' }));
  expect(kept).toHaveValue(text);
  expect(kept).toHaveAttribute('readonly');
  expect(kept).toBeEnabled();
}

describe('text of a refused handoff step', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
    mocks.getQueue.mockResolvedValue([mine, second]);
    for (const action of [
      mocks.closeSupportHandoff,
      mocks.reassignSupportHandoff,
      mocks.updateSupportHandoffPublicResponse,
    ])
      action.mockResolvedValue(STALE);
  });

  describe.each(['reassign', 'close'] as const)('%s', step => {
    const reason = () => row().getByTestId(`staff-support-handoff-${step}-reason`);

    it.each([
      ['the row stays without its form', [closed, second]],
      ['the row leaves the list', [second]],
    ])('stays readable with later changes when %s', async (_name, queue) => {
      const view = await renderPage({ status: 'all' });
      fireEvent.input(reason(), { target: { value: 'My typed reason' } });
      await submit(`staff-support-handoff-${step}-form`);
      expect(keptTexts()).toEqual([]);
      fireEvent.input(reason(), { target: { value: 'My better reason' } });

      await refreshTo(view, queue);
      expectKept('My better reason');

      await refreshTo(view, [mine, second]);
      expect(keptTexts()).toEqual([]);
      expect(reason()).toHaveValue('My better reason');
    });
  });

  it('keeps a colleague chosen after the refusal when the row comes back', async () => {
    const view = await renderPage({ status: 'all' });
    const colleague = () => row().getByTestId('staff-support-handoff-reassign-staff');
    fireEvent.input(row().getByTestId('staff-support-handoff-reassign-reason'), {
      target: { value: 'My typed reason' },
    });
    await submit('staff-support-handoff-reassign-form');
    fireEvent.change(colleague(), { target: { value: 'staff-2' } });
    await refreshTo(view, [second]);
    await refreshTo(view, [mine, second]);
    expect(colleague()).toHaveValue('staff-2');
  });

  it('stays readable for a response when the row becomes read-only', async () => {
    const view = await renderPage({ status: 'all' });
    await toggleDetail();
    fireEvent.change(responseInput(), { target: { value: 'My typed answer' } });
    await submit('staff-support-handoff-public-response-form');
    expect(keptTexts()).toEqual([]);

    await refreshTo(view, [reassigned, second]);
    expect(screen.getByTestId('staff-support-handoff-public-response-readonly')).toBeVisible();
    expectKept('My typed answer');
    await toggleDetail();
    expectKept('My typed answer');
  });

  it('stays readable for a response when the row leaves the list, and returns with it', async () => {
    const view = await renderPage({ status: 'all' });
    await toggleDetail();
    fireEvent.change(responseInput(), { target: { value: 'My typed answer' } });
    await submit('staff-support-handoff-public-response-form');

    await refreshTo(view, [second]);
    expectKept('My typed answer');
    await refreshTo(view, [mine, second]);
    await toggleDetail();
    expect(responseInput()).toHaveValue('My typed answer');
    expect(keptTexts()).toEqual([]);
  });

  it('keeps an answer that was typed but not sent when the row becomes read-only', async () => {
    const view = await renderPage({ status: 'all' });
    await toggleDetail();
    fireEvent.change(responseInput(), { target: { value: 'Not sent yet' } });
    await refreshTo(view, [closed, second]);
    expectKept('Not sent yet');
  });

  it('keeps what was typed while the refusal was on its way', async () => {
    const late = deferred<unknown>();
    mocks.closeSupportHandoff.mockReturnValue(late.promise);
    const view = await renderPage({ status: 'all' });
    const reason = row().getByTestId('staff-support-handoff-close-reason');
    fireEvent.input(reason, { target: { value: 'First words' } });
    await submit('staff-support-handoff-close-form');
    fireEvent.input(reason, { target: { value: 'First words and more' } });
    await act(() => late.resolve(STALE));
    await refreshTo(view, [second]);
    expectKept('First words and more');
  });
});

describe('the refusal messages', () => {
  it.each(['en', 'sq', 'mk', 'sr', 'de'])('promise nothing about the text in %s', async locale => {
    const { default: catalogue } = await import(`@/messages/${locale}/agent-claims.json`);
    const { actions, detail } = catalogue['agent-claims'].claims.support_handoffs;
    for (const message of [actions.refused, actions.unconfirmed, detail.public_response_refused])
      expect(message).not.toMatch(/\btext\b|teksti|текст|tekst|\bText\b/i);
    expect(actions.kept_text).toMatch(/text|tekst|текст/i);
  });
});
