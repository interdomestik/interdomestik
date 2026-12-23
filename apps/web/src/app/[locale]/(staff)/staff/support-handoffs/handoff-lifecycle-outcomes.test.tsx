import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mocks, pageTree, renderPage } from './_core.entry.shared.test-support';
import { applyDefaultMocks, queueItem } from './_core.entry.test-support';
import {
  alerts,
  announced,
  deferred,
  DENIED,
  FAILED,
  inRow,
  mine,
  rows,
  second,
  STALE,
  version,
} from './handoff-outcomes.test-support';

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
