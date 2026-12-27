import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity } from 'react';
import { describe, expect, it } from 'vitest';
import {
  chooseReturn,
  confirm,
  copy,
  deferred,
  installScreenMocks,
  lists,
  lose,
  mocks,
  own,
  past,
  pending,
  ready,
  reason,
  recorded,
  renew,
  screenOf,
  settle,
  start,
} from './MemberImportReview.test-support';

// A failed read of the route removes the whole screen. What it owed has to be there on the next one.
installScreenMocks();

const original = {
  entity: 'entity-1',
  listId: 'list-1',
  choice: 'rejected',
  reason: 'duplicate',
  key: 'key-1',
  intent: 'intent-1',
};
async function replaced() {
  cleanup();
  return start();
}

describe('an unconfirmed decision after the screen was lost', () => {
  it('that was recorded is found by a check, with no second decision', async () => {
    await lose();
    const user = await replaced();
    const card = await screen.findByTestId('import-review-unknown');
    expect(card).not.toHaveTextContent(reason);
    expect(screen.queryByTestId('import-review-queue')).not.toBeInTheDocument();
    mocks.outcome.mockResolvedValueOnce(recorded('rejected'));
    mocks.list.mockResolvedValue(lists([], [past('rejected', own)]));
    await user.click(screen.getByTestId('import-review-check-outcome'));
    expect(await screen.findByTestId('import-review-result-recorded')).toBeInTheDocument();
    expect(mocks.outcome).toHaveBeenCalledWith(original);
    expect(mocks.decide).toHaveBeenCalledOnce();
  });

  it('that was not recorded needs a check, a fresh proof and a new confirmation', async () => {
    await lose();
    const user = await replaced();
    await screen.findByTestId('import-review-unknown');
    expect(screen.queryByTestId('import-review-renew')).not.toBeInTheDocument();
    await renew(user);
    await screen.findByTestId('import-review-reconfirm');
    expect(mocks.review).toHaveBeenLastCalledWith({ mode: 'renew', ...original });
    expect(mocks.decide).toHaveBeenCalledOnce();
    await user.click(screen.getByTestId('import-review-confirm-again'));
    expect(mocks.decide).toHaveBeenLastCalledWith({
      ...original,
      proof: 'proof-2',
      confirmed: true,
    });
  });

  it('is forgotten for another session', async () => {
    await lose();
    mocks.list.mockResolvedValue(lists([], [], { viewer: 'viewer-2' }));
    await replaced();
    expect(await screen.findByTestId('import-review-note-sessionChanged')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(copy.note.sessionChanged);
    expect(screen.queryByTestId('import-review-check-outcome')).not.toBeInTheDocument();
    expect(mocks.outcome).not.toHaveBeenCalled();
  });
});

it('sends no decision whose permission came while the router hid the screen', async () => {
  const page = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{screenOf()}</Activity>;
  const view = render(page('visible'));
  const user = userEvent.setup();
  mocks.review.mockResolvedValueOnce(pending());
  await user.click(await screen.findByTestId('import-review-open'));
  await screen.findByTestId('import-review-detail');
  await chooseReturn(user);
  const permission = deferred();
  mocks.review.mockReturnValueOnce(permission.promise);
  await confirm(user);
  await waitFor(() => expect(mocks.review).toHaveBeenCalledTimes(2));
  view.rerender(page('hidden'));
  await settle(permission, ready());
  view.rerender(page('visible'));
  expect(await screen.findByTestId('import-review-queue')).toBeVisible();
  expect(mocks.decide).not.toHaveBeenCalled();
});
