import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mocks, pageTree, renderPage } from './_core.entry.shared.test-support';
import { applyDefaultMocks, queueItem } from './_core.entry.test-support';

const STALE = { success: false, code: 'CONFLICT', error: 'Conflict' };
const DENIED = { success: false, code: 'FORBIDDEN', error: 'Forbidden' };
const FAILED = { success: false, code: 'INTERNAL_SERVER_ERROR', error: 'Internal Server Error' };
const REFUSED = 'detail.public_response_refused';
const mine = { ...queueItem, needsFollowUp: true, staffId: 'staff-1', status: 'accepted' } as const;
const second = { ...mine, id: 'handoff-2', subject: 'Second request' };

function detail(publicResponseVersion: number, publicResponse: string) {
  return {
    contactPreference: 'phone',
    memberReply: { memberReply: null, memberReplyAt: null, memberReplyResponseVersion: null },
    publicResponse: { publicResponse, publicResponseAt: null, publicResponseVersion },
    source: 'member_help',
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

/** The outcomes above the rows, as the live region announces them. */
const alerts = () =>
  within(screen.getByTestId('staff-support-handoffs-list'))
    .queryAllByRole('alert')
    .map(alert => alert.textContent);
const announced = (subject: string, label: string, message: string) =>
  `${subject} · ${queueItem.member.name}. ${label}: ${message}`;
const RESPONSE = 'detail.public_response_label';
const rows = () => screen.getAllByTestId('staff-support-handoffs-row');
const inRow = (index: number) => within(rows()[index]);
const responseInput = (index: number) =>
  inRow(index).getByTestId('staff-support-handoff-public-response-input');
const version = (form: HTMLElement) => form.querySelector('input[name="expectedVersion"]');

async function openDetail(index = 0) {
  await act(() => {
    fireEvent.click(inRow(index).getByTestId('staff-support-handoff-detail-toggle'));
  });
}

async function respond(text: string, index = 0) {
  fireEvent.change(responseInput(index), { target: { value: text } });
  await act(() => {
    fireEvent.submit(inRow(index).getByTestId('staff-support-handoff-public-response-form'));
  });
}

describe('support handoff response outcome', () => {
  beforeEach(() => {
    applyDefaultMocks(mocks);
    mocks.getQueue.mockResolvedValue([mine, second]);
    mocks.getSupportHandoffDetail.mockResolvedValue(detail(3, 'First answer'));
  });

  it('keeps the row and the typed text, and takes the current version, after a stale response', async () => {
    mocks.updateSupportHandoffPublicResponse.mockResolvedValue(STALE);
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail();
    mocks.getSupportHandoffDetail.mockResolvedValue(detail(4, 'Answer from a colleague'));
    await respond('My typed answer');

    expect(rows()).toHaveLength(2);
    const section = inRow(0).getByTestId('staff-support-handoff-public-response-section');
    expect(within(section).getByText(REFUSED)).toBeVisible();
    expect(alerts()).toEqual([announced(mine.subject, RESPONSE, REFUSED)]);
    expect(section).toHaveTextContent('Answer from a colleague');
    expect(responseInput(0)).toHaveValue('My typed answer');
    expect(
      version(within(section).getByTestId('staff-support-handoff-public-response-form'))
    ).toHaveValue('4');

    mocks.updateSupportHandoffPublicResponse.mockResolvedValue({ success: true, data: {} });
    await respond('My typed answer');
    expect(
      mocks.updateSupportHandoffPublicResponse.mock.lastCall?.at(-1).get('expectedVersion')
    ).toBe('4');
    expect(rows()).toHaveLength(1);
  });

  it('shows a denied response even when the handoff can no longer be read', async () => {
    mocks.updateSupportHandoffPublicResponse.mockResolvedValue(DENIED);
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail();
    mocks.getSupportHandoffDetail.mockResolvedValue(null);
    await respond('My typed answer');

    expect(rows()).toHaveLength(2);
    expect(inRow(0).getByText(REFUSED)).toBeVisible();
    expect(responseInput(0)).toHaveValue('My typed answer');
  });

  it('keeps the typed text when the outcome is unknown', async () => {
    mocks.updateSupportHandoffPublicResponse.mockRejectedValue(new Error('network'));
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail();
    await respond('My typed answer');

    expect(rows()).toHaveLength(2);
    expect(inRow(0).getByRole('alert')).toHaveTextContent('detail.unavailable');
    expect(responseInput(0)).toHaveValue('My typed answer');
  });

  it.each([
    ['refusal', STALE, 2],
    ['success', { success: true, data: {} }, 1],
  ])('keeps a late %s on its own handoff after switching', async (_name, outcome, remaining) => {
    const late = deferred<unknown>();
    mocks.updateSupportHandoffPublicResponse.mockReturnValue(late.promise);
    await renderPage({ attention: 'needs_follow_up' });
    await openDetail(0);
    await respond('Text for the first', 0);
    await openDetail(0);
    await openDetail(1);
    fireEvent.change(responseInput(1), { target: { value: 'Text for the second' } });
    await act(() => {
      late.resolve(outcome);
    });

    expect(rows()).toHaveLength(remaining);
    const other = inRow(remaining - 1);
    expect(other.getByText('Second request')).toBeVisible();
    expect(responseInput(remaining - 1)).toHaveValue('Text for the second');
    expect(other.queryByRole('alert')).not.toBeInTheDocument();
    if (remaining === 1) return;
    await openDetail(0);
    expect(alerts()).toEqual([announced(mine.subject, RESPONSE, REFUSED)]);
    expect(inRow(0).getByText(REFUSED)).toBeVisible();
    expect(responseInput(0)).toHaveValue('Text for the first');
  });
});

describe('support handoff response outcome without its row', () => {
  it.each([
    ['refusal', STALE, REFUSED],
    ['unexpected failure', FAILED, 'actions.unconfirmed'],
  ])('shows a late %s', async (_name, answer, message) => {
    applyDefaultMocks(mocks);
    const late = deferred<unknown>();
    mocks.getQueue.mockResolvedValue([mine]);
    mocks.updateSupportHandoffPublicResponse.mockReturnValue(late.promise);
    const view = await renderPage();
    await openDetail();
    await respond('My typed answer');
    mocks.getQueue.mockResolvedValue([]);
    view.rerender(await pageTree({ status: 'closed' }));
    await act(() => {
      late.resolve(answer);
    });
    expect(alerts()).toEqual([announced(mine.subject, RESPONSE, message)]);
  });
});

const refusal = (action: string, subject: string = queueItem.subject) =>
  announced(subject, `actions.${action}`, 'actions.refused');

async function submitLifecycle(action: 'accept' | 'reassign' | 'close', index = 0) {
  const form = inRow(index).getByTestId(`staff-support-handoff-${action}-form`);
  const reason = within(form).queryByRole('textbox');
  if (reason) fireEvent.change(reason, { target: { value: 'My typed reason' } });
  await act(() => {
    fireEvent.submit(form);
  });
}

describe('support handoff lifecycle outcome', () => {
  const actions = {
    accept: mocks.acceptSupportHandoff,
    close: mocks.closeSupportHandoff,
    reassign: mocks.reassignSupportHandoff,
  };

  beforeEach(() => applyDefaultMocks(mocks));

  it.each(['reassign', 'close'] as const)(
    'shows a refused %s beside it, keeps the reason and sends the refreshed version',
    async action => {
      mocks.getQueue.mockResolvedValue([mine, second]);
      actions[action].mockResolvedValue(STALE);
      const view = await renderPage();
      const staff = inRow(0).getByRole('combobox');
      fireEvent.change(staff, { target: { value: 'staff-2' } });
      await submitLifecycle(action);

      expect(alerts()).toEqual([refusal(action)]);
      expect(inRow(0).getByTestId(`staff-support-handoff-${action}`)).toHaveAccessibleDescription(
        'actions.refused'
      );
      expect(inRow(1).queryByText('actions.refused')).not.toBeInTheDocument();
      expect(mocks.routerRefresh).toHaveBeenCalledOnce();

      mocks.getQueue.mockResolvedValue([{ ...mine, lifecycleVersion: 5 }, second]);
      view.rerender(await pageTree());
      const form = inRow(0).getByTestId(`staff-support-handoff-${action}-form`);
      expect(version(form)).toHaveValue('5');
      expect(within(form).getByRole('textbox')).toHaveValue('My typed reason');
      expect(inRow(0).getByRole('combobox')).toHaveValue('staff-2');
      expect(alerts()).toEqual([refusal(action)]);

      actions[action].mockResolvedValue({ success: true, data: {} });
      await act(() => {
        fireEvent.submit(form);
      });
      expect(actions[action].mock.lastCall?.at(-1).get('expectedVersion')).toBe('5');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(within(form).getByRole('textbox')).toHaveValue('');
      expect(inRow(0).getByRole('combobox')).toHaveValue(
        action === 'reassign' ? 'staff-1' : 'staff-2'
      );
    }
  );

  it.each(['row that stays', 'row that comes back'])(
    'never replaces a chosen colleague who is no longer offered, in a %s',
    async how => {
      mocks.getQueue.mockResolvedValue([mine]);
      mocks.reassignSupportHandoff.mockResolvedValue(STALE);
      const view = await renderPage();
      fireEvent.change(inRow(0).getByRole('combobox'), { target: { value: 'staff-2' } });
      await submitLifecycle('reassign');
      expect(mocks.reassignSupportHandoff.mock.lastCall?.at(-1).get('nextStaffId')).toBe('staff-2');

      if (how === 'row that comes back') {
        mocks.getQueue.mockResolvedValue([]);
        view.rerender(await pageTree({ status: 'closed' }));
        mocks.getQueue.mockResolvedValue([mine]);
      }
      mocks.findManyStaff.mockResolvedValue([
        { email: 'staff@example.com', id: 'staff-1', name: 'Staff One', role: 'staff' },
        { email: 'staff3@example.com', id: 'staff-3', name: 'Staff Three', role: 'staff' },
      ]);
      view.rerender(await pageTree());

      const choice = inRow(0).getByRole('combobox');
      expect(choice).toHaveValue('');
      expect(choice).toHaveDisplayValue('actions.reassign_choose');
      expect(choice).toBeInvalid();
      const form = inRow(0).getByTestId('staff-support-handoff-reassign-form');
      if (how === 'row that stays')
        expect(within(form).getByRole('textbox')).toHaveValue('My typed reason');
      await submitLifecycle('reassign');
      expect(mocks.reassignSupportHandoff).toHaveBeenCalledOnce();

      fireEvent.change(choice, { target: { value: 'staff-3' } });
      mocks.reassignSupportHandoff.mockResolvedValue({ success: true });
      await submitLifecycle('reassign');
      const sent = mocks.reassignSupportHandoff.mock.lastCall?.at(-1);
      expect([sent.get('nextStaffId'), sent.get('reason')]).toEqual(['staff-3', 'My typed reason']);
    }
  );

  it('keeps a refused accept visible when a colleague took the handoff out of the queue', async () => {
    const other = { ...queueItem, id: 'handoff-2', subject: 'Second request' };
    mocks.getQueue.mockResolvedValue([queueItem, other]);
    mocks.acceptSupportHandoff.mockResolvedValue(STALE);
    const view = await renderPage();
    await submitLifecycle('accept');
    expect(alerts()).toEqual([refusal('accept')]);

    mocks.getQueue.mockResolvedValue([other]);
    view.rerender(await pageTree());
    expect(rows()).toHaveLength(1);
    expect(inRow(0).queryByText('actions.refused')).not.toBeInTheDocument();
    expect(alerts()).toEqual([refusal('accept')]);
  });

  it.each([
    ['refusal', () => STALE, 'actions.refused'],
    ['lost answer', () => Promise.reject(new Error('network')), 'actions.unconfirmed'],
    ['unexpected failure', () => FAILED, 'actions.unconfirmed'],
  ])('shows a late %s after the filters took its row away', async (_name, answer, message) => {
    const late = deferred<unknown>();
    mocks.getQueue.mockResolvedValue([queueItem]);
    mocks.acceptSupportHandoff.mockReturnValue(late.promise);
    const view = await renderPage();
    await submitLifecycle('accept');

    mocks.getQueue.mockResolvedValue([]);
    view.rerender(await pageTree({ status: 'closed' }));
    expect(screen.queryByTestId('staff-support-handoffs-row')).not.toBeInTheDocument();
    expect(alerts()).toEqual([]);
    await act(() => {
      late.resolve(answer());
    });
    expect(alerts()).toEqual([announced(queueItem.subject, 'actions.accept', message)]);

    // The row that comes back carries the same outcome, and a confirmed retry removes it.
    mocks.getQueue.mockResolvedValue([queueItem]);
    view.rerender(await pageTree());
    expect(inRow(0).getByText(message)).toBeVisible();
    mocks.acceptSupportHandoff.mockResolvedValue({ success: true });
    await submitLifecycle('accept');
    expect(alerts()).toEqual([]);
  });

  it('keeps a step that is still pending disabled when its row comes back', async () => {
    const late = deferred<unknown>();
    mocks.getQueue.mockResolvedValue([queueItem]);
    mocks.acceptSupportHandoff.mockReturnValue(late.promise);
    const view = await renderPage();
    await submitLifecycle('accept');
    mocks.getQueue.mockResolvedValue([]);
    view.rerender(await pageTree({ status: 'closed' }));
    mocks.getQueue.mockResolvedValue([queueItem]);
    view.rerender(await pageTree());

    expect(inRow(0).getByTestId('staff-support-handoff-accept')).toBeDisabled();
    await submitLifecycle('accept');
    expect(mocks.acceptSupportHandoff).toHaveBeenCalledOnce();
    await act(() => {
      late.resolve({ success: true });
    });
    expect(inRow(0).getByTestId('staff-support-handoff-accept')).toBeEnabled();
  });

  it('keeps a refused accept in the row when the row stays without the form', async () => {
    mocks.getQueue.mockResolvedValue([queueItem]);
    mocks.acceptSupportHandoff.mockResolvedValue(DENIED);
    const view = await renderPage({ status: 'all' });
    await submitLifecycle('accept');

    mocks.getQueue.mockResolvedValue([{ ...queueItem, status: 'accepted', staffId: 'staff-2' }]);
    view.rerender(await pageTree({ status: 'all' }));
    expect(screen.queryByTestId('staff-support-handoff-accept-form')).not.toBeInTheDocument();
    expect(alerts()).toEqual([refusal('accept')]);
  });

  it('keeps a late refusal on its own handoff after acting on another', async () => {
    const late = deferred<unknown>();
    mocks.getQueue.mockResolvedValue([mine, second]);
    mocks.closeSupportHandoff.mockReturnValueOnce(late.promise);
    await renderPage();
    await submitLifecycle('close', 0);
    await submitLifecycle('close', 1);
    await act(() => {
      late.resolve(STALE);
    });

    expect(alerts()).toEqual([refusal('close')]);
    expect(inRow(0).getByText('actions.refused')).toBeVisible();
    expect(inRow(1).queryByText('actions.refused')).not.toBeInTheDocument();
  });

  it.each(['accept', 'reassign', 'close'] as const)(
    'shows no refusal after a confirmed %s',
    async action => {
      mocks.getQueue.mockResolvedValue([action === 'accept' ? queueItem : mine]);
      await renderPage();
      await submitLifecycle(action);
      expect(actions[action]).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(mocks.routerRefresh).not.toHaveBeenCalled();
    }
  );
});
