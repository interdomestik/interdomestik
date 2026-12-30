import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  click,
  disarmAccountTabUnloadWarning,
  fetchViewer,
  opening,
  press,
  response,
  review,
  reviewControl,
  staff,
  staffControl,
} from './member-import-events.test-support';

const stalls = ['no headers', 'headers only', 'partial body'] as const;
type Stall = (typeof stalls)[number];

function stall(kind: Stall) {
  if (kind === 'no headers') {
    fetchViewer.mockReturnValueOnce(staff.deferred().promise);
    return;
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (kind === 'partial body')
        controller.enqueue(new TextEncoder().encode('<div data-viewer='));
    },
  });
  fetchViewer.mockResolvedValueOnce(
    new Response(body, { status: 200, headers: { 'content-type': 'text/html' } })
  );
}

const controls = [
  {
    kind: 'staff',
    event: 'check',
    action: staff.mocks.preview,
    notice: 'staff-import-account-notice',
  },
  {
    kind: 'staff',
    event: 'submit',
    action: staff.mocks.submit,
    notice: 'staff-import-account-notice',
  },
  {
    kind: 'review',
    event: 'open',
    action: review.mocks.review,
    notice: 'import-review-account-notice',
  },
  {
    kind: 'review',
    event: 'confirm',
    action: review.mocks.review,
    notice: 'import-review-dialog-notice',
  },
  {
    kind: 'review',
    event: 'reconfirm',
    action: review.mocks.decide,
    notice: 'import-review-account-notice',
  },
] as const;

it.each(controls.flatMap(control => stalls.map(failure => ({ ...control, failure }))))(
  '$kind $event frees the control at 10 seconds ($failure)',
  async ({ kind, event, action, notice, failure }) => {
    opening(kind);
    const button = await (kind === 'staff' ? staffControl(event) : reviewControl(event));
    const before = action.mock.calls.length;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      fetchViewer.mockClear();
      stall(failure);
      await press(() => fireEvent.click(button));
      expect(fetchViewer).toHaveBeenCalledOnce();
      await act(() => vi.advanceTimersByTimeAsync(9_900));
      expect(button).toBeDisabled();
      expect(screen.queryByTestId(notice)).not.toBeInTheDocument();
      expect(action).toHaveBeenCalledTimes(before);
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(screen.getByTestId(notice)).toBeVisible();
      expect(button).toBeEnabled();
      expect(fetchViewer.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
      expect(action).toHaveBeenCalledTimes(before);
      await press(() => fireEvent.click(button));
      expect(action).toHaveBeenCalledTimes(before + 1);
    } finally {
      vi.useRealTimers();
    }
  }
);

it.each(['deadline', 'dismiss', 'expire', 'leave'] as const)(
  'ends a hung decision question on %s while the prepared dialog is still open',
  async end => {
    const { person } = opening('review');
    await screen.findByTestId('member-import-review');
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const expiresAt = Date.now() + (end === 'expire' ? 1000 : 60_000);
      review.mocks.review.mockResolvedValueOnce(review.pending('ready', { expiresAt }));
      await press(() => click('import-review-open'));
      await press(() => click('import-review-return'));
      fireEvent.click(screen.getByRole('radio', { name: review.reason }));
      fetchViewer.mockResolvedValueOnce(response(person));
      stall('headers only');
      await press(() => click('import-review-confirm'));
      expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');

      if (end === 'deadline') {
        await act(() => vi.advanceTimersByTimeAsync(9_900));
        expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
        await act(() => vi.advanceTimersByTimeAsync(100));
        expect(screen.getByRole('status')).toHaveTextContent(review.copy.note.notSent);
      }
      if (end === 'dismiss') await press(() => click('import-review-cancel'));
      if (end === 'expire') await act(() => vi.advanceTimersByTimeAsync(1000));
      if (end === 'leave') await press(disarmAccountTabUnloadWarning);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(review.mocks.decide).not.toHaveBeenCalled();
      expect(fetchViewer.mock.lastCall?.[1]?.signal?.aborted).toBe(true);

      if (end === 'deadline') {
        await press(() => click('import-review-return'));
        fireEvent.click(screen.getByRole('radio', { name: review.reason }));
        await press(() => click('import-review-confirm'));
        expect(review.mocks.decide).toHaveBeenCalledOnce();
      }
    } finally {
      vi.useRealTimers();
    }
  }
);

it.each(['staff', 'review'] as const)(
  'a hung first %s list is LOST and can be retried',
  async kind => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      stall('no headers');
      await act(() => {
        opening(kind);
        return Promise.resolve();
      });
      const action = kind === 'staff' ? staff.mocks.list : review.mocks.list;
      const label = kind === 'staff' ? staff.copy.retry : review.shared.retry;
      await act(() => vi.advanceTimersByTimeAsync(9_900));
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
      expect(action).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(100));
      const retry = screen.getByRole('button', { name: label });
      expect(retry).toBeEnabled();
      await press(() => fireEvent.click(retry));
      expect(action).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  }
);

it('a hung automatic review load is LOST and releases the next question in the lane', async () => {
  review.mocks.list.mockResolvedValue(
    review.lists([review.item()], [review.past('approved', null, 'prior')], { moreHistory: true })
  );
  const { person } = opening('review');
  const open = await reviewControl('open');
  review.mocks.review.mockReset().mockReturnValue(staff.deferred().promise);
  await press(() => fireEvent.click(open));
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  try {
    fetchViewer.mockClear().mockResolvedValueOnce(response(person));
    stall('partial body');
    const next = () => screen.getByRole('button', { name: review.shared.history.next });
    await press(() => fireEvent.click(next()));
    expect(fetchViewer).toHaveBeenCalledTimes(2);
    const queued = staff.deferred();
    fetchViewer.mockReturnValueOnce(queued.promise);
    await press(() => fireEvent.click(next()));
    await act(() => vi.advanceTimersByTimeAsync(9_900));
    expect(fetchViewer).toHaveBeenCalledTimes(2);
    expect(review.mocks.list).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(fetchViewer).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('status')).toHaveTextContent(review.copy.note.loadFailed);
    expect(review.mocks.review).toHaveBeenCalledOnce();
    await staff.settle(queued, response(person));
    expect(review.mocks.list).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
