import { readAccountTabMarker } from '@/lib/account-tab-browser';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import {
  calls,
  chooseFile,
  disarmAccountTabUnloadWarning,
  fetchViewer,
  marker,
  opening,
  otherMember,
  outage,
  press,
  response,
  review,
  reviewControl,
  staff,
  staffControl,
  warned,
} from './member-import-events.test-support';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';

it.each([
  ['staff', 'same'],
  ['review', 'same'],
  ['staff', '503'],
  ['review', '503'],
] as const)('%s first list in a fresh tab when the import ask gives %s', async (kind, result) => {
  window.localStorage.clear();
  const guard = staff.deferred();
  const ask = staff.deferred();
  if (kind === 'review') review.mocks.list.mockResolvedValueOnce(review.lists([]));
  fetchViewer.mockReturnValueOnce(guard.promise).mockReturnValueOnce(ask.promise);
  const { person } = opening(kind, false, { fresh: true });
  const list = kind === 'staff' ? staff.mocks.list : review.mocks.list;
  await waitFor(() => expect(fetchViewer).toHaveBeenCalledTimes(2));
  expect(readAccountTabMarker()).toBeNull();
  expect(list).not.toHaveBeenCalled();

  await staff.settle(guard, response(person));
  expect(readAccountTabMarker()).toBe(accountTabViewer(person));
  const loading = kind === 'staff' ? 'staff-import-loading' : 'import-review-loading';
  expect(screen.getByTestId(loading)).toBeVisible();
  expect(list).not.toHaveBeenCalled();

  await staff.settle(ask, result === 'same' ? response(person) : outage());
  const retryName = kind === 'staff' ? staff.copy.retry : review.shared.retry;
  if (result === '503') {
    expect(list).not.toHaveBeenCalled();
    const retry = screen.getByRole('button', { name: retryName });
    expect(retry).toBeEnabled();
    await press(() => fireEvent.click(retry));
    expect(fetchViewer).toHaveBeenCalledTimes(3);
  }

  expect(list).toHaveBeenCalledOnce();
  const ready = kind === 'staff' ? 'staff-member-import' : 'member-import-review';
  expect(screen.getByTestId(ready)).toBeVisible();
  expect(screen.queryByRole('button', { name: retryName })).not.toBeInTheDocument();
  if (kind === 'staff') expect(screen.getByLabelText(staff.copy.file)).toBeVisible();
  else expect(screen.getByTestId('import-review-queue-empty')).toBeVisible();
});

it.each(['staff', 'review'] as const)(
  '%s asks again before loading a reopened Activity',
  async kind => {
    const { show } = opening(kind);
    const list = kind === 'staff' ? staff.mocks.list : review.mocks.list;
    await waitFor(() => expect(list).toHaveBeenCalledOnce());
    show(false);
    fetchViewer.mockClear().mockResolvedValue(outage());
    show(true);
    await waitFor(() => expect(fetchViewer).toHaveBeenCalledOnce());
    expect(list).toHaveBeenCalledOnce();
    expect(warned()).toBe(false);
  }
);

it.each(['staff', 'review'] as const)(
  '%s focus and visibility preserve the visible state on 503',
  async kind => {
    opening(kind);
    const root = await screen.findByTestId(
      kind === 'staff' ? 'staff-member-import' : 'member-import-review'
    );
    if (kind === 'staff') chooseFile();
    const before = root.textContent;
    const list = kind === 'staff' ? staff.mocks.list : review.mocks.list;
    fetchViewer.mockResolvedValue(outage());
    await press(() => {
      fireEvent.focus(window);
      fireEvent(document, new Event('visibilitychange'));
    });
    expect(list).toHaveBeenCalledOnce();
    expect(root).toBeVisible();
    expect(root.textContent).toBe(before);
    expect(warned()).toBe(false);
  }
);

const cases = [
  ['staff', 'check'],
  ['staff', 'submit'],
  ['staff', 'submit again'],
  ['staff', 'outcome'],
  ['staff', 'renew'],
  ['staff', 'retry'],
  ['staff', 'page'],
  ['staff', 'leave'],
  ['review', 'open'],
  ['review', 'reload'],
  ['review', 'confirm'],
  ['review', 'reconfirm'],
  ['review', 'outcome'],
  ['review', 'renew'],
  ['review', 'retry'],
  ['review', 'page'],
  ['review', 'leave'],
] as const;

const outcomes = ['same', '503', 'other', 'marker', 'hide', 'leaving'] as const;
const rows = cases.flatMap(([kind, event]) =>
  outcomes.map(result => [kind, event, result] as const)
);

function firstAction(kind: 'staff' | 'review', event: string) {
  if (kind === 'staff') {
    if (event === 'check' || event === 'renew') return staff.mocks.preview;
    if (event.startsWith('submit')) return staff.mocks.submit;
    if (event === 'outcome') return staff.mocks.outcome;
    return staff.mocks.list;
  }
  if (event === 'outcome') return review.mocks.outcome;
  if (event === 'reconfirm') return review.mocks.decide;
  if (['open', 'reload', 'confirm', 'renew'].includes(event)) return review.mocks.review;
  return review.mocks.list;
}

function visibleState() {
  return Array.from(
    document.querySelectorAll(
      '[data-testid="staff-import-chosen-file"], [data-testid="staff-import-eligible"], [data-testid="import-review-detail"], nav'
    ),
    node => node.textContent
  );
}

type AskResult = (typeof outcomes)[number];

function interrupt(result: AskResult, hide: () => void) {
  if (result === 'marker') marker(otherMember);
  if (result === 'hide') hide();
  if (result === 'leaving') disarmAccountTabUnloadWarning();
}

function expectRefused(kind: 'staff' | 'review') {
  expect(warned()).toBe(false);
  return screen.findByTestId(kind === 'staff' ? 'staff-import-refused' : 'import-review-refused');
}

function expectUnchanged(
  button: HTMLElement,
  before: ReturnType<typeof visibleState>,
  warning: boolean
) {
  expect(visibleState()).toEqual(before);
  expect(button).toBeEnabled();
  expect(warned()).toBe(warning);
}

it.each(rows)('%s %s when the ask gives %s', async (kind, event, result) => {
  if (kind === 'staff') {
    staff.mocks.list.mockResolvedValue(
      staff.imports({ submissions: [staff.submission()], hasMore: true })
    );
  } else {
    review.mocks.list.mockResolvedValue(
      review.lists([review.item()], [review.past('approved', null, 'prior')], { moreHistory: true })
    );
  }
  if (event === 'retry') fetchViewer.mockResolvedValueOnce(outage());
  const { person, show } = opening(kind);
  const button = await (kind === 'staff' ? staffControl(event) : reviewControl(event));
  const before = { calls: calls(kind), state: visibleState(), warning: warned() };
  const action = firstAction(kind, event);
  const actionCalls = action.mock.calls.length;
  action.mockReturnValueOnce(staff.deferred().promise);
  fetchViewer.mockClear();
  const answer = staff.deferred();
  fetchViewer.mockReturnValueOnce(answer.promise);
  fireEvent.click(button);
  expect(calls(kind)).toBe(before.calls);
  expect(warned()).toBe(before.warning);
  await waitFor(() => expect(fetchViewer).toHaveBeenCalledOnce());
  interrupt(result, () => show(false));
  await act(async () => {
    const present = result === 'other' ? otherMember : person;
    answer.resolve(result === '503' ? outage() : response(present));
    if (result === 'same') {
      // Only the account response and its body are asynchronous. The request starts in that commit.
      await waitFor(() => expect(action).toHaveBeenCalledTimes(actionCalls + 1));
    }
  });
  if (result === 'same') {
    expect(calls(kind)).toBe(before.calls + 1);
    const writes = event.startsWith('submit') || event === 'reconfirm';
    expect(warned()).toBe(event !== 'leave' && (writes || before.warning));
    return;
  }
  expect(calls(kind)).toBe(before.calls);
  if (result === 'other') expect(await expectRefused(kind)).toBeVisible();
  else if (result !== 'hide')
    expectUnchanged(button, before.state, result !== 'leaving' && before.warning);
  if (result === '503') {
    await press(() => fireEvent.click(button));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(actionCalls + 1));
    expect(calls(kind)).toBe(before.calls + 1);
  }
});
