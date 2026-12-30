import { act, fireEvent, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  click,
  fetchViewer,
  opening,
  press,
  response,
  review,
  reviewControl,
  staff,
  staffControl,
} from './member-import-events.test-support';

it.each(['submit', 'submit again'])('withdrawn verification cancels %s', async event => {
  const { person } = opening('staff');
  const button = await staffControl(event);
  const before = staff.mocks.submit.mock.calls.length;
  const answer = staff.deferred();
  fetchViewer.mockClear().mockReturnValueOnce(answer.promise);
  await press(() => fireEvent.click(button));
  const checkbox = screen.getByRole('checkbox');
  await press(() => fireEvent.click(checkbox));
  expect(checkbox).not.toBeChecked();
  await press(() => fireEvent.click(checkbox));
  expect(button).toBeEnabled();
  await staff.settle(answer, response(person));
  expect(staff.mocks.submit).toHaveBeenCalledTimes(before);
  await press(() => fireEvent.click(button));
  expect(staff.mocks.submit).toHaveBeenCalledTimes(before + 1);
  expect(staff.mocks.submit.mock.lastCall?.[1].get('verified')).toBe('yes');
});

it('changing the return reason cancels its question and sends only the new reason', async () => {
  const { person } = opening('review');
  const button = await reviewControl('confirm');
  const answer = staff.deferred();
  fetchViewer.mockClear().mockReturnValueOnce(answer.promise);
  await press(() => fireEvent.click(button));
  const choices = within(screen.getByRole('dialog')).getAllByRole<HTMLInputElement>('radio');
  const otherReason = choices.find(choice => !choice.checked)!;
  await press(() => fireEvent.click(otherReason));
  expect(button).toBeEnabled();
  await staff.settle(answer, response(person));
  expect(review.mocks.review).toHaveBeenCalledOnce();
  await press(() => fireEvent.click(button));
  expect(review.mocks.review).toHaveBeenCalledTimes(2);
  expect(review.mocks.review.mock.lastCall?.[0]?.reason).toBe(otherReason.value);
});

it.each(['staff', 'review'] as const)(
  'closing the %s leave warning withdraws the pending leave',
  async kind => {
    const { person } = opening(kind);
    const leave = await (kind === 'staff' ? staffControl('leave') : reviewControl('leave'));
    const action = kind === 'staff' ? staff.mocks.list : review.mocks.list;
    const toggle = kind === 'staff' ? 'staff-import-choose-other' : 'import-review-leave-open';
    const answer = staff.deferred();
    fetchViewer.mockClear().mockReturnValueOnce(answer.promise);
    const before = action.mock.calls.length;
    await press(() => fireEvent.click(leave));
    await press(() => click(toggle));
    await press(() => click(toggle));
    expect(screen.getByTestId(leave.dataset.testid!)).toBeEnabled();
    await staff.settle(answer, response(person));
    expect(action).toHaveBeenCalledTimes(before);
  }
);

it('a missing live tick sends nothing even when the checkbox did not fire change', async () => {
  const { person } = opening('staff');
  const button = await staffControl('submit');
  const answer = staff.deferred();
  fetchViewer.mockReturnValueOnce(answer.promise);
  await press(() => fireEvent.click(button));
  screen.getByRole<HTMLInputElement>('checkbox').checked = false;
  await staff.settle(answer, response(person));
  expect(staff.mocks.submit).not.toHaveBeenCalled();
});

it('a stalled byte copy gives the staff check back before starting an account question', async () => {
  opening('staff');
  await screen.findByTestId('staff-member-import');
  const file = staff.file('synthetic-A.csv');
  let resolveBytes!: (bytes: ArrayBuffer) => void;
  const bytes = new Promise<ArrayBuffer>(resolve => {
    resolveBytes = resolve;
  });
  vi.spyOn(file, 'arrayBuffer').mockReturnValueOnce(bytes);
  fireEvent.change(screen.getByLabelText(staff.copy.file), { target: { files: [file] } });
  const button = screen.getByTestId('staff-import-check');
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  try {
    fetchViewer.mockClear();
    await press(() => fireEvent.click(button));
    await act(() => vi.advanceTimersByTimeAsync(9_900));
    expect(button).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByTestId('staff-import-account-notice')).toBeVisible();
    expect(button).toBeEnabled();
    expect(fetchViewer).not.toHaveBeenCalled();
    expect(staff.mocks.preview).not.toHaveBeenCalled();
    await press(() => fireEvent.click(button));
    expect(staff.mocks.preview).toHaveBeenCalledOnce();
    await press(() => resolveBytes(new ArrayBuffer(0)));
    expect(staff.mocks.preview).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('choosing another entity cancels the staff check before it has an answer', async () => {
  staff.mocks.list.mockResolvedValue(
    staff.imports({
      entities: [
        { id: 'a', name: 'Entity A' },
        { id: 'b', name: 'Entity B' },
      ],
    })
  );
  const { person } = opening('staff');
  const entity = await screen.findByRole('combobox', { name: staff.copy.entity });
  fireEvent.change(entity, { target: { value: 'a' } });
  const button = await staffControl('check');
  const answer = staff.deferred();
  fetchViewer.mockClear().mockReturnValueOnce(answer.promise);
  await press(() => fireEvent.click(button));
  await press(() => fireEvent.change(entity, { target: { value: 'b' } }));
  expect(fetchViewer.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
  await staff.settle(answer, response(person));
  expect(staff.mocks.preview).not.toHaveBeenCalled();
  const retry = await staffControl('check');
  await press(() => fireEvent.click(retry));
  expect(staff.mocks.preview).toHaveBeenCalledTimes(1);
  expect(staff.mocks.preview.mock.lastCall?.[1].get('entity')).toBe('b');
});
