import { recall } from './member-import-sealed';
import {
  calls,
  chooseFile,
  click,
  fetchViewer,
  htmlResponse,
  opening,
  otherMember,
  outage,
  press,
  response,
  review,
  reviewControl,
  staff,
  staffControl,
  staffPerson,
  warned,
} from './member-import-events.test-support';
import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
function visibleState() {
  return Array.from(
    document.querySelectorAll('[data-testid="staff-import-chosen-file"], nav'),
    node => node.textContent
  );
}

it('keeps the checked file and history on unanswered submit and page presses', async () => {
  staff.mocks.list.mockResolvedValue(
    staff.imports({ submissions: [staff.submission()], hasMore: true })
  );
  opening('staff');
  const submit = await staffControl('submit');
  const before = visibleState();
  fetchViewer.mockResolvedValue(outage());
  await press(() => fireEvent.click(submit));
  await press(() => fireEvent.click(screen.getByRole('button', { name: staff.copy.history.next })));
  expect(staff.mocks.submit).not.toHaveBeenCalled();
  expect(staff.mocks.list).toHaveBeenCalledOnce();
  expect(screen.getByTestId('staff-import-eligible')).toHaveTextContent('synthetic-A.csv');
  expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
  expect(visibleState()).toEqual(before);
  expect(warned()).toBe(false);
});

it('keeps evidence when a ready preparation has no account answer', async () => {
  const { person } = opening('review');
  const button = await reviewControl('confirm');
  fetchViewer.mockResolvedValueOnce(response(person)).mockResolvedValueOnce(outage());
  await press(() => fireEvent.click(button));
  expect(review.mocks.decide).not.toHaveBeenCalled();
  expect(screen.getByTestId('import-review-detail')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent(review.copy.note.notSent);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(warned()).toBe(false);
  await press(() => click('import-review-return'));
  fireEvent.click(screen.getByRole('radio', { name: review.reason }));
  await press(() => click('import-review-confirm'));
  expect(review.mocks.decide).toHaveBeenCalledOnce();
});

async function withExpiringView(
  run: (person: ReturnType<typeof opening>['person']) => Promise<void>
) {
  const { person } = opening('review');
  await screen.findByTestId('member-import-review');
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  try {
    review.mocks.review.mockResolvedValueOnce(
      review.pending('ready', { expiresAt: Date.now() + 1000 })
    );
    await press(() => click('import-review-open'));
    await press(() => click('import-review-return'));
    fireEvent.click(screen.getByRole('radio', { name: review.reason }));
    await run(person);
  } finally {
    vi.useRealTimers();
  }
}

async function expireView() {
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByTestId('import-review-expired')).toBeVisible();
}

it('no decision is sent after a prepared view expires and its ask fails', async () => {
  await withExpiringView(async person => {
    const answer = staff.deferred();
    fetchViewer.mockResolvedValueOnce(response(person)).mockReturnValueOnce(answer.promise);
    await press(() => click('import-review-confirm'));
    await expireView();
    await staff.settle(answer, outage());
    expect(review.mocks.decide).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(warned()).toBe(false);
  });
  review.mocks.review.mockResolvedValueOnce(review.pending());
  await press(() => click('import-review-reload'));
  await press(() => click('import-review-return'));
  fireEvent.click(screen.getByRole('radio', { name: review.reason }));
  await press(() => click('import-review-confirm'));
  expect(review.mocks.decide).toHaveBeenCalledOnce();
});

it('a view that expires during the confirmation press refuses a subsequent same answer', async () => {
  await withExpiringView(async person => {
    const answer = staff.deferred();
    fetchViewer.mockReturnValueOnce(answer.promise);
    await press(() => click('import-review-confirm'));
    await expireView();
    await staff.settle(answer, response(person));
    expect(review.mocks.review).toHaveBeenCalledOnce();
    expect(review.mocks.decide).not.toHaveBeenCalled();
    expect(warned()).toBe(false);
  });
});

it('refuses and clears recovery memory if another person answers while a write is owed', async () => {
  const { show } = opening('staff');
  const button = await staffControl('outcome');
  expect(warned()).toBe(true);
  fetchViewer.mockClear().mockImplementation(() => Promise.resolve(response(otherMember)));
  const before = calls('staff');
  await press(() => fireEvent.click(button));
  expect(screen.getByTestId('staff-import-refused')).toBeVisible();
  expect(screen.queryByRole('button', { name: staff.copy.retry })).not.toBeInTheDocument();
  expect(fetchViewer).toHaveBeenCalledOnce();
  expect(calls('staff')).toBe(before);
  expect(warned()).toBe(false);
  expect(recall('staff')).toBeNull();
  show(false);
});

it.each([false, true])(
  'subsequent check or file choice during an ask, new file = %s',
  async replaceFile => {
    const { person } = opening('staff');
    const button = await staffControl('check');
    const answer = staff.deferred();
    fetchViewer.mockClear().mockReturnValueOnce(answer.promise);
    await press(() => fireEvent.click(button));
    if (replaceFile) chooseFile('synthetic-B.csv');
    else fireEvent.click(button);
    expect(fetchViewer).toHaveBeenCalledOnce();
    await staff.settle(answer, response(person));
    expect(staff.mocks.preview).toHaveBeenCalledTimes(replaceFile ? 0 : 1);
    if (replaceFile)
      expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('synthetic-B.csv');
  }
);

it('closing the confirmation aborts its ask before preparation', async () => {
  const { person } = opening('review');
  const button = await reviewControl('confirm');
  const answer = staff.deferred();
  fetchViewer.mockReturnValueOnce(answer.promise);
  await press(() => fireEvent.click(button));
  await press(() => click('import-review-cancel'));
  await staff.settle(answer, response(person));
  expect(review.mocks.review).toHaveBeenCalledOnce();
  expect(review.mocks.decide).not.toHaveBeenCalled();
  expect(warned()).toBe(false);
});

it('shows loadFailed when a page answer starts a load whose ask fails', async () => {
  review.mocks.list.mockResolvedValue(
    review.lists([review.item()], [review.past('approved', null, 'prior')], { moreHistory: true })
  );
  const { person } = opening('review');
  const button = await reviewControl('open');
  review.mocks.review.mockReset().mockReturnValue(staff.deferred().promise);
  await press(() => fireEvent.click(button));
  fetchViewer.mockResolvedValueOnce(response(person)).mockResolvedValueOnce(outage());
  await press(() =>
    fireEvent.click(screen.getByRole('button', { name: review.shared.history.next }))
  );
  expect(await screen.findByTestId('import-review-queue')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent(review.copy.note.loadFailed);
  expect(review.mocks.review).toHaveBeenCalledOnce();
  expect(review.mocks.decide).not.toHaveBeenCalled();
});

it('a write answer delivered during the ask invalidates a pending repeat', async () => {
  staff.mocks.list.mockResolvedValue(
    staff.imports({ submissions: [staff.submission()], hasMore: true })
  );
  const { person } = opening('staff');
  const submit = await staffControl('submit');
  const submitted = staff.deferred();
  staff.mocks.submit.mockReturnValueOnce(submitted.promise);
  await press(() => fireEvent.click(submit));
  await press(() => fireEvent.click(screen.getByRole('button', { name: staff.copy.history.next })));
  staff.mocks.outcome.mockResolvedValue(staff.unknown);
  await press(() => click('staff-import-check-outcome'));
  await press(() => click('staff-import-renew'));
  fireEvent.click(await screen.findByRole('checkbox'));
  const answer = staff.deferred();
  fetchViewer.mockReturnValueOnce(answer.promise);
  await press(() => click('staff-import-submit'));
  const reads = staff.mocks.list.mock.calls.length;
  await staff.settle(submitted, staff.recorded());
  expect(screen.getByRole('button', { name: staff.copy.history.previous })).toBeDisabled();
  await staff.settle(answer, response(person));
  expect(staff.mocks.list).toHaveBeenCalledTimes(reads + 1);
  expect(staff.mocks.submit).toHaveBeenCalledOnce();
  expect(warned()).toBe(true);
});

it('a lost decision can only ask for its outcome after reopening by a press', async () => {
  const { show } = opening('review');
  const button = await reviewControl('outcome');
  expect(button).toBeVisible();
  show(false);
  show(true);
  const check = await screen.findByTestId('import-review-check-outcome');
  expect(review.mocks.outcome).not.toHaveBeenCalled();
  expect(review.mocks.decide).toHaveBeenCalledOnce();
  await press(() => fireEvent.click(check));
  expect(review.mocks.outcome).toHaveBeenCalledOnce();
  expect(review.mocks.decide).toHaveBeenCalledOnce();
});

it('main checks at 45 seconds independently of the import ask at 40 seconds', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
  const { show } = opening('staff', true);
  const button = await staffControl('check');
  fetchViewer.mockImplementation(() => Promise.resolve(response(staffPerson)));
  await press(() => fireEvent.focus(window));
  clock.mockReturnValue(40_000);
  fetchViewer.mockResolvedValue(outage());
  await press(() => fireEvent.click(button));
  clock.mockReturnValue(41_000);
  show(false);
  clock.mockReturnValue(45_000);
  fetchViewer.mockClear().mockResolvedValue(htmlResponse('<div data-viewer=""></div>'));
  await press(() => fireEvent.focus(window));
  expect(fetchViewer).toHaveBeenCalledOnce();
  expect(document.documentElement).toHaveAttribute('data-account-tab-leaving');
});
